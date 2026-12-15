import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldIssue, WorkspaceError } from "@/lib/workspace";

const titles: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  413: "Payload Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
};

function titleFor(status: number) {
  return titles[status] ?? (status >= 400 && status < 500 ? "Request Error" : "Server Error");
}

function incomingRequestId(request?: Request) {
  const candidate = request?.headers.get("x-request-id")?.trim();
  if (!candidate) return randomUUID();
  return /^[A-Za-z0-9._:-]{1,128}$/.test(candidate) ? candidate : randomUUID();
}

export function toFieldErrors(
  issues: readonly { path?: readonly PropertyKey[]; message: string }[],
): FieldIssue[] {
  return issues.map((issue) => ({
    field: issue.path?.length ? issue.path.map(String).join(".") : "_",
    message: issue.message,
  }));
}

export function validationError(
  issues: readonly { path?: readonly PropertyKey[]; message: string }[],
  fallback = "Invalid input.",
  status = 422,
) {
  return new WorkspaceError(issues[0]?.message ?? fallback, status, toFieldErrors(issues));
}

type ProblemInput = {
  status: number;
  detail: string;
  title?: string;
  type?: string;
  instance?: string;
  requestId?: string;
  errors?: FieldIssue[];
  headers?: HeadersInit;
};

/**
 * RFC 9457 problem details. `error` is retained for older clients that read
 * the pre-hardening `{ error }` shape.
 */
export function problemResponse(input: ProblemInput) {
  const requestId = input.requestId ?? randomUUID();
  const type = input.type ?? `https://classman.app/problems/${input.status}`;
  const body = {
    type,
    title: input.title ?? titleFor(input.status),
    status: input.status,
    detail: input.detail,
    ...(input.instance ? { instance: input.instance } : {}),
    requestId,
    error: input.detail,
    // Better Auth clients read `message`; keep it as a third compatibility alias.
    message: input.detail,
    ...(input.errors?.length ? { errors: input.errors } : {}),
  };
  const headers = new Headers(input.headers);
  headers.set("Content-Type", "application/problem+json; charset=utf-8");
  headers.set("X-Request-Id", requestId);
  return NextResponse.json(body, { status: input.status, headers });
}

export function jsonError(error: unknown, request?: Request) {
  const requestId = incomingRequestId(request);
  const instance = request ? new URL(request.url).pathname : undefined;

  if (error instanceof WorkspaceError) {
    const retryAfter = (error as WorkspaceError & { retryAfter?: number }).retryAfter;
    return problemResponse({
      status: error.status,
      detail: error.message,
      requestId,
      instance,
      errors: error.fields,
      headers: retryAfter ? { "Retry-After": String(retryAfter) } : undefined,
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const [status, detail] =
      error.code === "P2002"
        ? [409, "A record with that value already exists."]
        : error.code === "P2025"
          ? [404, "The requested record no longer exists."]
          : error.code === "P2003"
            ? [409, "This record is still referenced by other data."]
            : [500, "Something went wrong. Please try again."];
    if (status >= 500) console.error(error);
    return problemResponse({ status, detail, requestId, instance });
  }

  console.error(error);
  return problemResponse({
    status: 500,
    detail: "Something went wrong. Please try again.",
    requestId,
    instance,
  });
}

const MAX_JSON_BYTES = 1_000_000;

async function readBodyWithLimit(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new WorkspaceError("Request body is too large.", 413);
  }
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new WorkspaceError("Request body is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export async function readJson(request: Request) {
  // Read the stream ourselves so chunked bodies without Content-Length are
  // still bounded before buffering or parsing.
  const bytes = await readBodyWithLimit(request, MAX_JSON_BYTES);
  try {
    if (!bytes) return await request.json();
    const buffered = new Request("http://localhost/body", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    });
    return await buffered.json();
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError("Request body must be valid JSON.", 400);
  }
}

export async function readFormData(request: Request, maxBytes: number): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    throw new WorkspaceError("Use multipart form data.", 415);
  }
  let form: FormData;
  if (request.body) {
    const bytes = await readBodyWithLimit(request, maxBytes);
    if (!bytes) throw new WorkspaceError("Request body must be valid form data.", 400);
    const buffered = new Request("http://localhost/upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    });
    form = await buffered.formData().catch(() => {
      throw new WorkspaceError("Request body must be valid form data.", 400);
    });
  } else {
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new WorkspaceError("Request body is too large.", 413);
    }
    form = await request.formData().catch(() => {
      throw new WorkspaceError("Request body must be valid form data.", 400);
    });
  }
  return form;
}

export function methodNotAllowed(allow: string) {
  return problemResponse({
    status: 405,
    detail: "This method is not allowed for the requested resource.",
    headers: { Allow: allow },
  });
}
