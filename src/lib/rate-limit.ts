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
} as const satisfies Record<string, RateLimitPolicy>;

export class RateLimitError extends WorkspaceError {
  public retryAfter: number;
  constructor(retryAfter: number) {
    super("Too many requests. Please try again later.", 429);
    this.retryAfter = Math.max(1, Math.ceil(retryAfter));
  }
}

export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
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
    const oldest = buckets.keys().next().value;
    if (oldest) buckets.delete(oldest);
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

export function resetRateLimits() {
  buckets.clear();
  calls = 0;
}
