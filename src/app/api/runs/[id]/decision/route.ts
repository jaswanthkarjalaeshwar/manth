import { NextResponse } from "next/server";
import { z } from "zod";
import { setDecision } from "../../../../../discovery/runner.ts";
import { ID, db, fail, guard } from "../../../../../server/api.ts";

const Body = z.object({ recommendationId: z.string().regex(/^rec_[a-f0-9]{16}$/), decision: z.enum(["none", "saved", "rejected"]) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, true);
  if (g) return g;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const b = Body.parse(await req.json());
    return (await setDecision(await db(), id, b.recommendationId, b.decision)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (e) {
    return fail(e);
  }
}
