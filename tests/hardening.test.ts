import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { moduleLoader } from "./load-module.ts";

// src/lib/workspace.ts imports next/headers, so tests use the same minimal
// error contract the runtime loader provides instead of importing it directly.
class WorkspaceError extends Error {
  status: number;
  fields?: Array<{ field: string; message: string }>;
  constructor(message: string, status = 400, fields?: Array<{ field: string; message: string }>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

const workspaceStub = { WorkspaceError };

test("pagination defaults, caps and metadata are enforced", () => {
  const load = moduleLoader({ "@/lib/workspace": workspaceStub });
  const pagination = load<typeof import("../src/lib/pagination.ts")>("src/lib/pagination.ts");

  const defaults = pagination.parsePagination(new URLSearchParams());
  assert.equal(defaults.page, 1);
  assert.equal(defaults.pageSize, 50);

  const capped = pagination.parsePagination(new URLSearchParams({ page: "3", pageSize: "5000" }));
  assert.equal(capped.page, 3);
  assert.equal(capped.pageSize, 200);
  assert.equal(capped.skip, 400);
  assert.equal(capped.take, 200);

  assert.throws(
    () => pagination.parsePagination(new URLSearchParams({ pageSize: "0" })),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );
  assert.throws(
    () => pagination.parsePagination(new URLSearchParams({ page: "nope" })),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );

  const info = pagination.pageInfo(250, capped);
  assert.equal(info.page, 3);
  assert.equal(info.pageSize, 200);
  assert.equal(info.total, 250);
  assert.equal(info.totalPages, 2);
  assert.equal(info.hasNext, false);
  assert.equal(info.hasPrevious, true);
});

test("query filters are allowlisted and bounded", () => {
  const load = moduleLoader({ "@/lib/workspace": workspaceStub });
  const pagination = load<typeof import("../src/lib/pagination.ts")>("src/lib/pagination.ts");

  assert.equal(pagination.readEnumParam(new URLSearchParams({ status: "ACTIVE" }), "status", ["ACTIVE", "ARCHIVED"]), "ACTIVE");
  assert.throws(
    () => pagination.readEnumParam(new URLSearchParams({ status: "DROP TABLE" }), "status", ["ACTIVE", "ARCHIVED"]),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );
  assert.equal(pagination.readStringParam(new URLSearchParams({ q: " x ".repeat(50) }), "q", 80)?.length, 80);
  assert.throws(
    () => pagination.readDateParam(new URLSearchParams({ from: "not-a-date" }), "from"),
    (error: unknown) => error instanceof WorkspaceError && error.status === 422,
  );
});

test("generic routing cannot reach internal Prisma tables", () => {
  const load = moduleLoader({});
  const routing = load<typeof import("../src/lib/resource-routing.ts")>("src/lib/resource-routing.ts");

  for (const internal of ["users", "user", "account", "accounts", "verification", "invitations", "idempotency", "audit", "memberships"]) {
    assert.equal(routing.resolveResourceName(internal), null, `${internal} must not resolve to an exposed resource`);
  }
  assert.equal(routing.resolveResourceName("students"), "learners");
  assert.equal(routing.resolveResourceName("classes"), "groups");
  assert.equal(routing.resolveResourceName("homework"), "assignments");
  assert.equal(routing.resolveResourceName("sessions"), "sessions");
  assert.equal(routing.isResourceName("sessions"), true);
  assert.equal(routing.isResourceName("users"), false);

  assert.equal(routing.resourceMethodAllowed("sessions", "collection", "DELETE"), false);
  assert.equal(routing.resourceMethodAllowed("sessions", "collection", "GET"), true);
  assert.equal(routing.resourceMethodAllowed("assignments", "item", "PATCH"), true);
  assert.equal(routing.allowedResourceMethods("sessions", "collection"), "GET, POST");
});

test("catch-all routes reject internal resources before touching data", async () => {
  const load = moduleLoader({
    "next/server": { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
    "@/lib/api": {
      createResource: async () => ({}),
      listResource: async () => ({ data: [] }),
    },
    "@/lib/workspace": {
      ...workspaceStub,
      requireWorkspace: async () => ({ center: { id: "center" }, user: { id: "user" } }),
    },
  });
  const route = load<typeof import("../src/app/api/v1/[resource]/route.ts")>("src/app/api/v1/[resource]/route.ts");

  const response = await route.GET(
    new Request("http://localhost/api/v1/users", { headers: { "x-request-id": "route-req" } }),
    { params: Promise.resolve({ resource: "users" }) },
  );
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type"), "application/problem+json; charset=utf-8");
  assert.equal(response.headers.get("x-request-id"), "route-req");
  const problem = await response.json();
  assert.equal(problem.detail, "Unknown resource.");
  assert.equal(problem.requestId, "route-req");
});

test("session state transitions keep terminal sessions terminal", () => {
  const load = moduleLoader({});
  const rules = load<typeof import("../src/lib/scope-rules.ts")>("src/lib/scope-rules.ts");

  assert.equal(rules.canTransitionSession("SCHEDULED", "COMPLETED"), true);
  assert.equal(rules.canTransitionSession("SCHEDULED", "CANCELLED"), true);
  assert.equal(rules.canTransitionSession("COMPLETED", "SCHEDULED"), false);
  assert.equal(rules.canTransitionSession("COMPLETED", "COMPLETED"), true);
  assert.equal(rules.canTransitionSession("CANCELLED", "COMPLETED"), false);
});

test("upload validation sniffs file bytes and enforces caps", async () => {
  const load = moduleLoader({ "@/lib/workspace": workspaceStub });
  const upload = load<typeof import("../src/lib/upload.ts")>("src/lib/upload.ts");

  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
  const file = (data: Uint8Array, name: string, type = "application/octet-stream", size = data.byteLength) => ({
    name,
    type,
    size,
    arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer,
  });

  const valid = await upload.validateUpload(file(png, "proof.png"), {
    allowed: upload.ALLOWED_IMAGE_TYPES,
    maxBytes: 5 * 1024 * 1024,
    label: "payment proof",
  });
  assert.equal(valid.contentType, "image/png");

  await assert.rejects(
    upload.validateUpload(file(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), "fake.png"), {
      allowed: upload.ALLOWED_IMAGE_TYPES,
      maxBytes: 5 * 1024 * 1024,
      label: "payment proof",
    }),
    (error: unknown) => error instanceof WorkspaceError && error.status === 415,
  );

  await assert.rejects(
    upload.validateUpload(file(png, "too-big.png", "image/png", 6 * 1024 * 1024), {
      allowed: upload.ALLOWED_IMAGE_TYPES,
      maxBytes: 5 * 1024 * 1024,
      label: "payment proof",
    }),
    (error: unknown) => error instanceof WorkspaceError && error.status === 413,
  );
});

test("rate limits reject repeated attempts with retry metadata", () => {
  const load = moduleLoader({ "@/lib/workspace": workspaceStub });
  const limits = load<typeof import("../src/lib/rate-limit.ts")>("src/lib/rate-limit.ts");
  limits.resetRateLimits();

  const policy = { limit: 2, windowMs: 60_000 };
  const request = new Request("http://localhost/login", { headers: { "x-forwarded-for": "203.0.113.9" } });
  limits.enforceRateLimit(request, "test.sign-in", policy, "teacher@example.com");
  limits.enforceRateLimit(request, "test.sign-in", policy, "teacher@example.com");
  assert.throws(
    () => limits.enforceRateLimit(request, "test.sign-in", policy, "teacher@example.com"),
    (error: unknown) => error instanceof WorkspaceError && error.status === 429 && (error as { retryAfter?: number }).retryAfter! > 0,
  );
});

test("client IPs use the proxy-appended address and user limits are isolated", () => {
  const load = moduleLoader({ "@/lib/workspace": workspaceStub });
  const limits = load<typeof import("../src/lib/rate-limit.ts")>("src/lib/rate-limit.ts");
  limits.resetRateLimits();

  const request = new Request("http://localhost/export", {
    headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.9" },
  });
  assert.equal(limits.clientIp(request), "203.0.113.9");

  const realIpRequest = new Request("http://localhost/export", {
    headers: { "x-real-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.9" },
  });
  assert.equal(limits.clientIp(realIpRequest), "198.51.100.7");

  const policy = { limit: 1, windowMs: 60_000 };
  limits.enforceUserRateLimit("workspace.export", policy, "user-1");
  assert.throws(
    () => limits.enforceUserRateLimit("workspace.export", policy, "user-1"),
    (error: unknown) => error instanceof WorkspaceError && error.status === 429,
  );
  limits.enforceUserRateLimit("workspace.export", policy, "user-2");
});

test("idempotency keys reject unsafe values", () => {
  const load = moduleLoader({
    "@/lib/db": { db: {} },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": workspaceStub,
  });
  const idempotency = load<typeof import("../src/lib/idempotency.ts")>("src/lib/idempotency.ts");

  const withKey = (key: string) => new Request("http://localhost/payments", { headers: { "idempotency-key": key } });
  assert.equal(idempotency.idempotencyKey(withKey("payment-2026-0001")), "payment-2026-0001");
  for (const key of ["short", "contains space", "x".repeat(201)]) {
    assert.throws(
      () => idempotency.idempotencyKey(withKey(key)),
      (error: unknown) => error instanceof WorkspaceError && error.status === 422,
    );
  }
});

test("idempotent operations replay safely and reject key reuse", async () => {
  type Stored = {
    id: string;
    centerId: string;
    userId: string;
    scope: string;
    key: string;
    requestHash: string;
    statusCode: number;
    response: unknown;
    expiresAt: Date;
  };
  const rows = new Map<string, Stored>();
  const tx = {
    idempotencyKey: {
      findUnique: async ({ where }: { where: { centerId_userId_scope_key: Pick<Stored, "centerId" | "userId" | "scope" | "key"> } }) => {
        const lookup = where.centerId_userId_scope_key;
        return rows.get(`${lookup.centerId}:${lookup.userId}:${lookup.scope}:${lookup.key}`) ?? null;
      },
      create: async ({ data }: { data: Omit<Stored, "id"> }) => {
        const stored = { id: `key-${rows.size}`, ...data };
        rows.set(`${data.centerId}:${data.userId}:${data.scope}:${data.key}`, stored);
        return stored;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        for (const [key, value] of rows) if (value.id === where.id) rows.delete(key);
      },
    },
  };
  const load = moduleLoader({
    "@/lib/db": { db: { $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) } },
    "@/lib/db-lock": { advisoryXactLock: async () => undefined },
    "@/lib/workspace": workspaceStub,
  });
  const idempotency = load<typeof import("../src/lib/idempotency.ts")>("src/lib/idempotency.ts");

  const ctx = { center: { id: "center-1" }, user: { id: "user-1" } } as never;
  const request = (key?: string) => new Request("http://localhost/api/v1/payments", {
    method: "POST",
    headers: key ? { "idempotency-key": key } : {},
  });
  const operation = async () => {
    calls += 1;
    return { status: 201, body: { data: { id: "payment-1" } } };
  };

  let calls = 0;
  const first = await idempotency.withIdempotency(ctx, request("payment-2026-0001"), "payments.create", "hash-a", operation);
  assert.equal(first.replayed, false);
  assert.equal(calls, 1);

  const replay = await idempotency.withIdempotency(ctx, request("payment-2026-0001"), "payments.create", "hash-a", operation);
  assert.equal(replay.replayed, true);
  assert.equal(replay.status, 201);
  assert.equal(calls, 1);

  await assert.rejects(
    idempotency.withIdempotency(ctx, request("payment-2026-0001"), "payments.create", "hash-b", operation),
    (error: unknown) => error instanceof WorkspaceError && error.status === 409,
  );
  assert.equal(calls, 1);

  const withoutKey = await idempotency.withIdempotency(ctx, request(), "payments.create", "hash-a", operation);
  assert.equal(withoutKey.replayed, false);
  assert.equal(calls, 2);
});

test("problem responses use RFC 9457 fields and never leak internals", async () => {
  const load = moduleLoader({
    "next/server": { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
    "@/lib/workspace": workspaceStub,
  });
  const http = load<typeof import("../src/lib/http.ts")>("src/lib/http.ts");

  const request = new Request("http://localhost/api/v1/students", {
    headers: { "x-request-id": "req-123" },
  });
  const validation = http.jsonError(
    new WorkspaceError("Invalid input.", 422, [{ field: "name", message: "Name is required." }]),
    request,
  );
  assert.equal(validation.status, 422);
  assert.equal(validation.headers.get("content-type"), "application/problem+json; charset=utf-8");
  assert.equal(validation.headers.get("x-request-id"), "req-123");
  const problem = await validation.json();
  assert.equal(problem.type, "https://classman.app/problems/422");
  assert.equal(problem.title, "Unprocessable Content");
  assert.equal(problem.status, 422);
  assert.equal(problem.detail, "Invalid input.");
  assert.equal(problem.requestId, "req-123");
  assert.deepEqual(problem.errors, [{ field: "name", message: "Name is required." }]);

  const originalError = console.error;
  console.error = () => undefined;
  try {
    const internal = new Error("connect ECONNREFUSED postgres://user:secret@db:5432");
    const response = http.jsonError(internal, request);
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.detail, "Something went wrong. Please try again.");
    assert.equal(JSON.stringify(body).includes("ECONNREFUSED"), false);
    assert.equal(JSON.stringify(body).includes("secret"), false);
  } finally {
    console.error = originalError;
  }
});

test("email helpers strip header injection and control characters", () => {
  const load = moduleLoader({});
  const safety = load<typeof import("../src/lib/text-safety.ts")>("src/lib/text-safety.ts");

  assert.equal(safety.sanitizeEmailHeader("Hello\r\nBcc: attacker@example.com"), "Hello Bcc: attacker@example.com");
  assert.equal(safety.sanitizeEmailBody("Line one\u0000\r\nLine two\n\n\n\n\nLine three"), "Line one\nLine two\n\n\nLine three");
});

test("Mailgun webhook signatures and message ids are verified", () => {
  const load = moduleLoader({});
  const webhook = load<typeof import("../src/lib/mailgun-webhook.ts")>("src/lib/mailgun-webhook.ts");

  const key = "signing-key";
  const timestamp = "1765700000";
  const token = "token-123";
  const signature = createHmac("sha256", key).update(`${timestamp}${token}`).digest("hex");

  assert.equal(
    webhook.verifyMailgunSignature({ timestamp, token, signature }, key, Number(timestamp) * 1000),
    true,
  );
  assert.equal(
    webhook.verifyMailgunSignature({ timestamp, token, signature: "0".repeat(64) }, key, Number(timestamp) * 1000),
    false,
  );
  assert.equal(
    webhook.verifyMailgunSignature({ timestamp, token, signature }, key, (Number(timestamp) + 3600) * 1000),
    false,
  );
  assert.equal(webhook.normalizeMailgunMessageId(" <2026.abc@mg.example> "), "2026.abc@mg.example");
});

test("health probes are unauthenticated and expose minimal state", async () => {
  const load = moduleLoader({
    "next/server": { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
    "@/lib/http": { problemResponse: (input: { status: number; detail: string }) => Response.json({ status: input.status, detail: input.detail }, { status: input.status }) },
    "@/lib/db": { db: { $queryRaw: async () => [{ "?column?": 1 }] } },
  });

  const health = load<typeof import("../src/app/api/healthz/route.ts")>("src/app/api/healthz/route.ts");
  const ready = load<typeof import("../src/app/api/readyz/route.ts")>("src/app/api/readyz/route.ts");

  const live = await health.GET();
  assert.equal(live.status, 200);
  assert.equal((await live.json()).status, "ok");

  const readyResponse = await ready.GET();
  assert.equal(readyResponse.status, 200);
  assert.deepEqual((await readyResponse.json()).checks, { database: "ok" });
});

test("readiness returns 503 when the database is unavailable", async () => {
  const load = moduleLoader({
    "next/server": { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
    "@/lib/http": { problemResponse: (input: { status: number; detail: string }) => Response.json({ status: input.status, detail: input.detail }, { status: input.status }) },
    "@/lib/db": { db: { $queryRaw: async () => { throw new Error("connection refused"); } } },
  });
  const ready = load<typeof import("../src/app/api/readyz/route.ts")>("src/app/api/readyz/route.ts");

  const originalError = console.error;
  console.error = () => undefined;
  try {
    const response = await ready.GET();
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, 503);
  } finally {
    console.error = originalError;
  }
});
