import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { signals } from "@/lib/schema";
import { validateApiKey } from "@/lib/api-auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { eq } from "drizzle-orm";

// GET /api/signals/:id — public feed. Rate limited and CDN-cached.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const limited = enforceRateLimit(request, "signal", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  const [signal] = await getDb()
    .select()
    .from(signals)
    .where(eq(signals.id, parseInt(id, 10)))
    .limit(1);

  if (!signal) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(signal, {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}

// PUT /api/signals/:id — Lambda-facing, requires API key
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!validateApiKey(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();

  const [updated] = await getDb()
    .update(signals)
    .set(body)
    .where(eq(signals.id, parseInt(id, 10)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(updated);
}

// DELETE /api/signals/:id — Lambda-facing, requires API key
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!validateApiKey(_request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const [deleted] = await getDb()
    .delete(signals)
    .where(eq(signals.id, parseInt(id, 10)))
    .returning();

  if (!deleted) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
