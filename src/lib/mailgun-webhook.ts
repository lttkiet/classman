import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyMailgunSignature(
  input: { timestamp: string; token: string; signature: string },
  signingKey: string,
  now = Date.now(),
  toleranceSeconds = 15 * 60,
) {
  const timestamp = Number(input.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(now / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", signingKey)
    .update(`${input.timestamp}${input.token}`)
    .digest("hex");
  const provided = input.signature.toLowerCase();
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

export function normalizeMailgunMessageId(value: string) {
  return value.trim().replace(/^</, "").replace(/>$/, "");
}
