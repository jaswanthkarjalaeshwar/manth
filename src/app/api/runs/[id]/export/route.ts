import { NextResponse } from "next/server";
import { toExportDoc, toMarkdown } from "../../../../../discovery/export.ts";
import { getRunView } from "../../../../../discovery/runner.ts";
import { ID, db, fail, guard } from "../../../../../server/api.ts";
import { publicDemo } from "../../../../../demo/mode.ts";
import { recordedRun } from "../../../../../demo/recorded.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const demo = publicDemo();
  const g = demo ? null : guard(req);
  if (g) return g;
  const { id } = await ctx.params;
  if (!ID.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const v = demo ? recordedRun(id) : await getRunView(await db(), id);
    if (!v) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const fmt = new URL(req.url).searchParams.get("format") === "md" ? "md" : "json";
    const body = fmt === "md" ? toMarkdown(v) : JSON.stringify(toExportDoc(v), null, 2);
    return new NextResponse(body, {
      headers: {
        "Content-Type": fmt === "md" ? "text/markdown; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="manth-${id}.${fmt}"`,
      },
    });
  } catch (e) {
    return fail(e);
  }
}
