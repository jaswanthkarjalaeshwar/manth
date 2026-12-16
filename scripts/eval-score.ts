// Scores an evaluation from human labels. Reads labels.json (blind labels from /eval, keyed "case|repo")
// and falls back to the label column of labels.csv. Precision@5 counts missing results as not relevant.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
if (!dir) { console.error("Usage: npm run eval:score -- eval/results/<stamp>"); process.exit(2); }
const results = JSON.parse(readFileSync(`${dir}/results.json`, "utf8")) as { rows: { case: string; system: string; rank: number; repo: string; via: string }[]; cases: string[]; metrics: Record<string, unknown>[] };
const labels: Record<string, number> = existsSync(`${dir}/labels.json`) ? JSON.parse(readFileSync(`${dir}/labels.json`, "utf8")) : {};
const get = (c: string, repo: string) => labels[`${c}|${repo}`];
const lines: string[] = ["| System | Ideas fully labelled | Precision@5 (relevant) | Precision@5 (relevant or partly) | Relevant results total |", "|---|---|---|---|---|"];
const per: Record<string, { strict: number; loose: number; n: number; rel: number }> = {};
for (const sys of ["baseline", "manth"]) {
  let strict = 0, loose = 0, n = 0, rel = 0;
  for (const c of results.cases) {
    const rows = results.rows.filter((r) => r.case === c && r.system === sys).sort((a, b) => a.rank - b.rank);
    const seen = new Set<string>();
    const uniq = rows.filter((r) => !seen.has(r.repo) && seen.add(r.repo));
    if (uniq.some((r) => get(c, r.repo) === undefined)) continue; // only score ideas whose results are all labelled
    n++;
    const top = uniq.slice(0, 5);
    strict += top.filter((r) => get(c, r.repo) === 2).length / 5;
    loose += top.filter((r) => (get(c, r.repo) ?? 0) >= 1).length / 5;
    rel += uniq.filter((r) => get(c, r.repo) === 2).length;
  }
  per[sys] = { strict, loose, n, rel };
  lines.push(`| ${sys} | ${n} | ${n ? ((100 * strict) / n).toFixed(0) + "%" : "–"} | ${n ? ((100 * loose) / n).toFixed(0) + "%" : "–"} | ${rel} |`);
}
// Relevant results Manth found that the baseline did not, and how they were found.
const newRel = results.rows.filter((r) => r.system === "manth" && get(r.case, r.repo) === 2 && !results.rows.some((b) => b.system === "baseline" && b.case === r.case && b.repo === r.repo));
const byVia = newRel.reduce<Record<string, number>>((a, r) => ((a[r.via] = (a[r.via] ?? 0) + 1), a), {});
const text = `${lines.join("\n")}\n\nRelevant results found by Manth and not by the baseline: ${newRel.length} (${Object.entries(byVia).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}).\nLabels: ${Object.keys(labels).length}. Ideas are scored only when every result for them is labelled. Missing results count as not relevant (2 relevant of 5 slots = 40%).`;
writeFileSync(`${dir}/score.md`, text);
console.log(text);
