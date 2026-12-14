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

export async function readJson(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BYTES) {
    throw new WorkspaceError("Request body is too large.", 413);
  }
  return request.json().catch(() => {
    throw new WorkspaceError("Request body must be valid JSON.", 400);
  });
}

export function methodNotAllowed(allow: string) {
  return problemResponse({
    status: 405,
    detail: "This method is not allowed for the requested resource.",
    headers: { Allow: allow },
  });
}
