import { NextResponse } from "next/server";
import { z } from "zod";
import { Requirement } from "../../../core/contracts.ts";
import { createRun, listRuns } from "../../../discovery/runner.ts";
import { db, fail, guard } from "../../../server/api.ts";
import { quotaRefusal } from "../../../ops/metrics.ts";

export const dynamic = "force-dynamic";

const Body = z.object({
  idea: z.string(),
  constraints: z.unknown().optional(),
  requirements: z.array(Requirement).max(6).optional(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
});

export async function GET(req: Request) {
  const g = guard(req);
  if (g) return g;
  try {
    return NextResponse.json({ runs: await listRuns(await db()) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const g = guard(req, true);
  if (g) return g;
  try {
    const body = Body.parse(await req.json());
    const d = await db();
    const refusal = body.idempotencyKey && (await d.query("SELECT 1 FROM runs WHERE idempotency_key = $1", [body.idempotencyKey])).length ? null : await quotaRefusal(d);
    if (refusal) return NextResponse.json({ error: refusal }, { status: 429 });
    const r = await createRun(d, body);
    return NextResponse.json(r, { status: r.created ? 201 : 200 });
  } catch (e) {
    return fail(e);
  }
}
