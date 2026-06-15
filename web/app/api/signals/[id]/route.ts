import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getDb } from "@/lib/db";
import { signals } from "@/lib/schema";
import { validateApiKey } from "@/lib/api-auth";
import { eq } from "drizzle-orm";

// GET /api/signals/:id — user-facing, requires Clerk auth
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { userId, has } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!has({ plan: "subscriber" })) {
    return NextResponse.json({ error: "Active subscription required" }, { status: 403 });
  }

  const { id } = await params;
  const [signal] = await getDb()
    .select()
    .from(signals)
    .where(eq(signals.id, parseInt(id, 10)))
    .limit(1);

  if (!signal) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(signal);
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
