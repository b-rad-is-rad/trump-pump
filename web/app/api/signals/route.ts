import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { signals, type NewSignal } from "@/lib/schema";
import { validateApiKey } from "@/lib/api-auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { asc, desc, eq, sql, and } from "drizzle-orm";

const MAX_SEARCH_LENGTH = 100;

// GET /api/signals — public feed. Rate limited and CDN-cached.
export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "signals", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;

  const searchParams = request.nextUrl.searchParams;
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));
  const ticker = searchParams.get("ticker");
  const rawSearch = searchParams.get("q");
  const search = rawSearch ? rawSearch.slice(0, MAX_SEARCH_LENGTH) : null;
  const level = searchParams.get("level");
  const hasStock = searchParams.get("has_stock");
  const hasEndorsement = searchParams.get("has_endorsement");
  const sortBy = searchParams.get("sort") || "last_event_date";
  const sortDir = searchParams.get("order") === "asc" ? "asc" : "desc";
  const offset = (page - 1) * limit;

  const conditions = [];

  if (ticker) {
    const tickerUpper = ticker.toUpperCase();
    conditions.push(sql`${signals.ticker} ILIKE ${tickerUpper + "%"}`);
  }

  if (level) {
    const levelNum = parseInt(level, 10);
    if (!isNaN(levelNum)) {
      conditions.push(eq(signals.level, levelNum));
    }
  }

  if (hasStock === "true") {
    conditions.push(eq(signals.hasStock, true));
  }

  if (hasEndorsement === "true") {
    conditions.push(eq(signals.hasEndorsement, true));
  }

  if (search) {
    // Use ILIKE for fuzzy substring matching alongside tsvector for stemming/ranking
    const likePattern = `%${search}%`;
    // Strip non-alphanumerics per token and drop empties so a query of pure
    // punctuation can't produce an invalid to_tsquery (which 500s).
    const terms = search
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
      .filter(Boolean)
      .map((w) => `${w}:*`);

    if (terms.length > 0) {
      conditions.push(
        sql`(
          to_tsvector('english', ${signals.title} || ' ' || ${signals.details}) @@ to_tsquery('english', ${terms.join(" & ")})
          OR ${signals.title} ILIKE ${likePattern}
          OR ${signals.details} ILIKE ${likePattern}
        )`
      );
    } else {
      // No valid full-text terms — fall back to substring matching only.
      conditions.push(
        sql`(${signals.title} ILIKE ${likePattern} OR ${signals.details} ILIKE ${likePattern})`
      );
    }
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const sortColumns = {
    last_event_date: signals.lastEventDate,
    ticker: signals.ticker,
    net_position: signals.netPosition,
  } as const;
  const sortCol = sortColumns[sortBy as keyof typeof sortColumns] ?? signals.lastEventDate;
  // Keep signals without a net position (endorsement-only, no trades) out of the
  // way when sorting by it, regardless of direction.
  const orderBy =
    sortBy === "net_position"
      ? sql`${sortCol} ${sortDir === "asc" ? sql`asc` : sql`desc`} nulls last`
      : (sortDir === "asc" ? asc : desc)(sortCol);

  const [rows, countResult] = await Promise.all([
    getDb()
      .select()
      .from(signals)
      .where(where)
      .orderBy(orderBy)
      .limit(limit)
      .offset(offset),
    getDb()
      .select({ count: sql<number>`count(*)` })
      .from(signals)
      .where(where),
  ]);

  const total = Number(countResult[0].count);

  return NextResponse.json(
    {
      data: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    },
    {
      // Public data that only changes on the ingest Lambda cadence — let the
      // CDN absorb bursts (incl. bots) instead of hitting Neon per request.
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
      },
    }
  );
}

// POST /api/signals — Lambda-facing, requires API key
export async function POST(request: NextRequest) {
  if (!validateApiKey(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json()) as NewSignal;

  const [inserted] = await getDb().insert(signals).values(body).returning();

  return NextResponse.json(inserted, { status: 201 });
}
