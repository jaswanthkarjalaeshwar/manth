import { NextResponse } from "next/server";
import { getRunView } from "../../../../discovery/runner.ts";
import { ID, db, fail, guard } from "../../../../server/api.ts";
import { deleteRun } from "../../../../ops/metrics.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (g) return g;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const v = await getRunView(await db(), id);
    return v ? NextResponse.json(v) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, true);
  if (g) return g;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const d = await db();
    const [r] = await d.query<{ status: string }>("SELECT status FROM runs WHERE id = $1", [id]);
    if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (r.status === "running" || r.status === "queued") return NextResponse.json({ error: "Cancel the run before deleting it." }, { status: 409 });
    await deleteRun(d, id);
    return NextResponse.json({ deleted: id });
  } catch (e) {
    return fail(e);
  }
}
