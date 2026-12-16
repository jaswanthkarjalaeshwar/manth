// Versioned agent API. Local only: same loopback guard as the UI API. Thin routing over src/agent/service.ts.
import { NextResponse } from "next/server";
import * as svc from "../../../../agent/service.ts";
import { db, fail, guard } from "../../../../server/api.ts";
import { quotaRefusal } from "../../../../ops/metrics.ts";

export const dynamic = "force-dynamic";

function err(e: unknown) {
  if (e instanceof svc.ServiceError) {
    const status = e.code === "not_found" ? 404 : e.code === "invalid" ? 400 : 409;
    return NextResponse.json({ error: { code: e.code, message: e.message } }, { status });
  }
  return fail(e);
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: Request, ctx: Ctx) {
  const g = guard(req);
  if (g) return g;
  const p = (await ctx.params).path;
  const q = new URL(req.url).searchParams;
  try {
    const d = await db();
    if (p[0] === "discoveries" && p.length === 2) return NextResponse.json(await svc.status(d, p[1]));
    if (p[0] === "discoveries" && p[2] === "results" && p.length === 3)
      return NextResponse.json(await svc.results(d, p[1], { capabilityId: q.get("capability") ?? undefined, cursor: q.get("cursor") ?? undefined, limit: Number(q.get("limit")) || undefined }));
    if (p[0] === "discoveries" && p[2] === "evidence" && p.length === 4) return NextResponse.json(await svc.evidence(d, p[1], p[3]));
    if (p[0] === "discoveries" && p[2] === "brief" && p.length === 3) return NextResponse.json(await svc.brief(d, p[1], q.get("format") === "json" ? "json" : "markdown"));
    return NextResponse.json({ error: { code: "not_found", message: "Unknown endpoint" } }, { status: 404 });
  } catch (e) {
    return err(e);
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const g = guard(req, true);
  if (g) return g;
  const p = (await ctx.params).path;
  try {
    const d = await db();
    const body = await req.json().catch(() => ({}));
    if (p[0] === "discoveries" && p.length === 1) {
      const key = (body as { idempotencyKey?: string }).idempotencyKey;
      const refusal = key && (await d.query("SELECT 1 FROM runs WHERE idempotency_key = $1", [key])).length ? null : await quotaRefusal(d);
      if (refusal) return NextResponse.json({ error: { code: "conflict", message: refusal } }, { status: 429 });
      const r = await svc.discover(d, body);
      return NextResponse.json(r, { status: r.created ? 202 : 200 });
    }
    if (p[0] === "discoveries" && p[2] === "compare" && p.length === 3) return NextResponse.json(await svc.compare(d, p[1], (body as { partIds?: unknown }).partIds));
    if (p[0] === "discoveries" && p[2] === "cancel" && p.length === 3) return NextResponse.json(await svc.cancel(d, p[1]));
    return NextResponse.json({ error: { code: "not_found", message: "Unknown endpoint" } }, { status: 404 });
  } catch (e) {
    return err(e);
  }
}
