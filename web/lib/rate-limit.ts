import { NextRequest, NextResponse } from "next/server";

// Lightweight in-memory rate limiter for the public read endpoints.
//
// NOTE: this is per-instance. On Vercel's serverless runtime each instance
// keeps its own Map, so this is a backstop that throttles a single hot
// instance — it is NOT a strict global limit. The real edge protection is a
// Vercel WAF rate-limiting rule on `/api/*` (configured in the Vercel
// dashboard / `vercel firewall`), which runs before the function and DB are
// ever touched. For a strict cross-instance app-level limit, swap the Map for
// Upstash Redis via `@upstash/ratelimit`.

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Opportunistically drop expired buckets so the Map can't grow unbounded
// under a spray of unique IPs.
function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
}

export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

export function rateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const existing = buckets.get(key);
  if (!existing || now >= existing.resetAt) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { ok: true, limit, remaining: limit - 1, resetAt };
  }

  existing.count += 1;
  return {
    ok: existing.count <= limit,
    limit,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
  };
}

// Best-effort client IP from the standard proxy headers Vercel sets.
export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

// Enforce a rate limit for `request` scoped by `bucket` name. Returns a 429
// NextResponse when over the limit, or null when the request may proceed.
export function enforceRateLimit(
  request: NextRequest,
  bucket: string,
  opts: { limit: number; windowMs: number }
): NextResponse | null {
  const ip = getClientIp(request);
  const result = rateLimit(`${bucket}:${ip}`, opts);

  const headers = {
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
    "RateLimit-Reset": String(Math.ceil((result.resetAt - Date.now()) / 1000)),
  };

  if (!result.ok) {
    return NextResponse.json(
      { error: "Too many requests" },
      {
        status: 429,
        headers: {
          ...headers,
          "Retry-After": String(Math.ceil((result.resetAt - Date.now()) / 1000)),
        },
      }
    );
  }

  return null;
}
