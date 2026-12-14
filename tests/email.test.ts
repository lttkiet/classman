import assert from "node:assert/strict";
import test from "node:test";

process.env.MAILGUN_API_KEY = "test-api-key";
process.env.MAILGUN_DOMAIN = "mg.nhiphoc.online";
process.env.MAILGUN_API_BASE = "https://api.eu.mailgun.net/v3";
process.env.MAILGUN_FROM = "Classman <hello@mg.nhiphoc.online>";
delete process.env.SMTP_HOST;
delete process.env.SMTP_FROM;

const { sendEmail } = await import("../src/lib/email.ts");

const originalFetch = globalThis.fetch;

function stubFetch(handler: typeof fetch) {
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = originalFetch;
  };
}

test("sends through the configured Mailgun API with the hello@ sender", async () => {
  let captured: { url: string; init: RequestInit } | undefined;
  const restore = stubFetch(async (input, init) => {
    captured = { url: String(input), init: init ?? {} };
    return new Response("", { status: 200 });
  });

  try {
    await sendEmail("parent@example.com", "Hello", "Body text");
  } finally {
    restore();
  }

  assert.equal(captured?.url, "https://api.eu.mailgun.net/v3/mg.nhiphoc.online/messages");
  const headers = new Headers(captured?.init.headers);
  assert.equal(headers.get("Authorization"), `Basic ${Buffer.from("api:test-api-key").toString("base64")}`);

  const body = captured?.init.body;
  assert.ok(body instanceof URLSearchParams);
  assert.equal(body.get("from"), "Classman <hello@mg.nhiphoc.online>");
  assert.equal(body.get("to"), "parent@example.com");
  assert.equal(body.get("subject"), "Hello");
  assert.equal(body.get("text"), "Body text");
});

test("surfaces Mailgun API errors so invitations report emailSent=false", async (t) => {
  t.mock.method(console, "error", () => {});
  const restore = stubFetch(async () => new Response("Forbidden", { status: 401 }));

  try {
    await assert.rejects(
      sendEmail("parent@example.com", "Hello", "Body text"),
      /Mailgun API error \(401\): Forbidden/,
    );
  } finally {
    restore();
  }
});

test("surfaces network failures instead of silently previewing", async (t) => {
  t.mock.method(console, "error", () => {});
  const restore = stubFetch(async () => {
    throw new Error("network unavailable");
  });

  try {
    await assert.rejects(
      sendEmail("parent@example.com", "Hello", "Body text"),
      /network unavailable/,
    );
  } finally {
    restore();
  }
});
