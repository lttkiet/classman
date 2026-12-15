import { WorkspaceError } from "@/lib/workspace";

export type RateLimitPolicy = {
  limit: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
};

type Bucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;
let calls = 0;

export const RATE_LIMITS = {
  signIn: { limit: 10, windowMs: 5 * 60_000 },
  signUp: { limit: 5, windowMs: 10 * 60_000 },
  passwordResetRequest: { limit: 5, windowMs: 15 * 60_000 },
  passwordReset: { limit: 10, windowMs: 15 * 60_000 },
  invitationToken: { limit: 30, windowMs: 15 * 60_000 },
  invitationRedeem: { limit: 10, windowMs: 15 * 60_000 },
  setup: { limit: 5, windowMs: 60 * 60_000 },
  workspaceExport: { limit: 10, windowMs: 60 * 60_000 },
  invitationSend: { limit: 30, windowMs: 60 * 60_000 },
  messageSend: { limit: 60, windowMs: 60 * 60_000 },
  feesExport: { limit: 30, windowMs: 60 * 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export class RateLimitError extends WorkspaceError {
  public retryAfter: number;
  constructor(retryAfter: number) {
    super("Too many requests. Please try again later.", 429);
    this.retryAfter = Math.max(1, Math.ceil(retryAfter));
  }
}

export function clientIp(request: Request) {
  // Prefer the proxy-owned x-real-ip address when present; fall back to the
  // right-most forwarded entry, which each proxy appends and cannot be spoofed
  // by the client once it reaches a trusted proxy.
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for")
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .at(-1);
  return forwarded || "unknown";
}
function pruneExpired(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function rateLimit(key: string, policy: RateLimitPolicy, now = Date.now()): RateLimitResult {
  calls += 1;
  if (calls % 500 === 0 || buckets.size >= MAX_BUCKETS) pruneExpired(now);
  if (buckets.size >= MAX_BUCKETS) {
    // Evict the bucket that resets soonest (closest to expiry) rather than
    // insertion order, which could drop long-lived active buckets first.
    let soonestKey: string | undefined;
    let soonestReset = Number.POSITIVE_INFINITY;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt < soonestReset) {
        soonestKey = key;
        soonestReset = bucket.resetAt;
      }
    }
    if (soonestKey) buckets.delete(soonestKey);
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + policy.windowMs;
    buckets.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      limit: policy.limit,
      remaining: Math.max(0, policy.limit - 1),
      resetAt,
      retryAfter: 0,
    };
  }

  existing.count += 1;
  const allowed = existing.count <= policy.limit;
  return {
    allowed,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - existing.count),
    resetAt: existing.resetAt,
    retryAfter: allowed ? 0 : Math.ceil((existing.resetAt - now) / 1000),
  };
}

export function enforceRateLimit(
  request: Request,
  scope: string,
  policy: RateLimitPolicy,
  discriminator = "",
) {
  const key = `${scope}:${clientIp(request)}:${discriminator.trim().toLowerCase()}`;
  const result = rateLimit(key, policy);
  if (!result.allowed) throw new RateLimitError(result.retryAfter);
  return result;
}

export function enforceUserRateLimit(
  scope: string,
  policy: RateLimitPolicy,
  userId: string,
) {
  const key = `${scope}:user:${userId.trim().toLowerCase()}`;
  const result = rateLimit(key, policy);
  if (!result.allowed) throw new RateLimitError(result.retryAfter);
  return result;
}

export function resetRateLimits() {
  buckets.clear();
  calls = 0;
}
