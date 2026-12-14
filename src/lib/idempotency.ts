import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { advisoryXactLock } from "@/lib/db-lock";
import { WorkspaceContext, WorkspaceError } from "@/lib/workspace";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60_000;

export function idempotencyKey(request: Request) {
  const raw = request.headers.get("idempotency-key")?.trim();
  if (!raw) return null;
  if (raw.length < 8 || raw.length > 200 || !/^[A-Za-z0-9._:-]+$/.test(raw)) {
    throw new WorkspaceError(
      "Idempotency-Key must be 8-200 characters using letters, numbers, dots, colons, underscores, or hyphens.",
      422,
      [{ field: "Idempotency-Key", message: "Use a valid idempotency key." }],
    );
  }
  return raw;
}

export function hashRequest(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return createHash("sha256").update(text).digest("hex");
}

export function hashUpload(input: { fileName: string; contentType: string; data: Uint8Array }) {
  return createHash("sha256")
    .update(input.fileName)
    .update("\0")
    .update(input.contentType)
    .update("\0")
    .update(input.data)
    .digest("hex");
}

type OperationResult<T> = { status: number; body: T };

export async function withIdempotency<T>(
  ctx: WorkspaceContext,
  request: Request,
  scope: string,
  requestHash: string,
  operation: (tx: Prisma.TransactionClient) => Promise<OperationResult<T>>,
): Promise<OperationResult<T> & { replayed: boolean }> {
  const key = idempotencyKey(request);

  if (!key) {
    const result = await db.$transaction((tx) => operation(tx));
    return { ...result, replayed: false };
  }

  return db.$transaction(async (tx) => {
    await advisoryXactLock(tx, `idempotency:${ctx.center.id}:${ctx.user.id}:${scope}:${key}`);
    const existing = await tx.idempotencyKey.findUnique({
      where: {
        centerId_userId_scope_key: {
          centerId: ctx.center.id,
          userId: ctx.user.id,
          scope,
          key,
        },
      },
    });
    if (existing && existing.expiresAt > new Date()) {
      if (existing.requestHash !== requestHash) {
        throw new WorkspaceError("This Idempotency-Key was already used with a different request.", 409, [
          { field: "Idempotency-Key", message: "Use a new key for a different request." },
        ]);
      }
      return { status: existing.statusCode, body: existing.response as T, replayed: true };
    }
    if (existing) {
      await tx.idempotencyKey.delete({ where: { id: existing.id } });
    }

    const result = await operation(tx);
    await tx.idempotencyKey.create({
      data: {
        centerId: ctx.center.id,
        userId: ctx.user.id,
        scope,
        key,
        requestHash,
        statusCode: result.status,
        response: JSON.parse(JSON.stringify(result.body)) as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      },
    });
    return { ...result, replayed: false };
  });
}
