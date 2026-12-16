import { NextResponse } from "next/server";
import { describeConfig } from "../../../core/config.ts";
import { countGraph } from "../../../graph/store.ts";
import { db, fail, guard } from "../../../server/api.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = guard(req);
  if (g) return g;
  try {
    const d = await db();
    const [{ ok }] = (await d.query<{ ok: number }>("SELECT 1 AS ok")) as [{ ok: number }];
    const migrations = (await d.query<{ id: string }>("SELECT id FROM schema_migrations ORDER BY id")).map((r) => r.id);
    return NextResponse.json({ status: "ok", database: ok === 1 ? "ok" : "error", migrations, graph: await countGraph(d), config: describeConfig() });
  } catch (e) {
    return fail(e);
  }
}
