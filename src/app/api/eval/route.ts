// Local labelling API for the evaluation (loopback only). Reads the newest eval/results/<stamp>/results.json
// and stores human relevance labels in labels.json next to it. Labels are my own judgments.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { guard } from "../../../server/api.ts";

export const dynamic = "force-dynamic";
const ROOT = resolve(process.cwd(), "eval/results");

function latest(): string | null {
  if (!existsSync(ROOT)) return null;
  const dirs = readdirSync(ROOT).filter((d) => /^\d{4}-\d{2}-\d{2}T/.test(d) && existsSync(join(ROOT, d, "results.json"))).sort();
  for (const d of dirs.reverse()) {
    const r = JSON.parse(readFileSync(join(ROOT, d, "results.json"), "utf8"));
    if (r.metrics?.some((m: { system: string }) => m.system === "manth")) return d;
  }
  return null;
}

export async function GET(req: Request) {
  const g = guard(req);
  if (g) return g;
  const d = latest();
  if (!d) return NextResponse.json({ error: "No evaluation with Manth results yet. Run npm run eval." }, { status: 404 });
  const results = JSON.parse(readFileSync(join(ROOT, d, "results.json"), "utf8"));
  const ds = JSON.parse(readFileSync(resolve(process.cwd(), "eval/dataset.json"), "utf8"));
  const lp = join(ROOT, d, "labels.json");
  const labels = existsSync(lp) ? JSON.parse(readFileSync(lp, "utf8")) : {};
  return NextResponse.json({ stamp: d, results, dataset: ds.cases, labels });
}

const Body = z.object({ stamp: z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d-]+$/), key: z.string().max(300), label: z.union([z.literal(0), z.literal(1), z.literal(2), z.null()]) });

export async function POST(req: Request) {
  const g = guard(req, true);
  if (g) return g;
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Invalid label" }, { status: 400 });
  const dir = join(ROOT, b.data.stamp);
  if (!existsSync(join(dir, "results.json"))) return NextResponse.json({ error: "Unknown evaluation" }, { status: 404 });
  const lp = join(dir, "labels.json");
  const labels = existsSync(lp) ? JSON.parse(readFileSync(lp, "utf8")) : {};
  if (b.data.label === null) delete labels[b.data.key];
  else labels[b.data.key] = b.data.label;
  writeFileSync(lp, JSON.stringify(labels, null, 2));
  return NextResponse.json({ ok: true, count: Object.keys(labels).length });
}
