import { NextResponse } from "next/server";
import { requestCancel } from "../../../../../discovery/runner.ts";
import { ID, db, fail, guard } from "../../../../../server/api.ts";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, true);
  if (g) return g;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const status = await requestCancel(await db(), id);
    return status ? NextResponse.json({ status }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}
