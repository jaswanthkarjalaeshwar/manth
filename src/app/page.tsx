import { existsSync, readFileSync } from "node:fs";
import { describeConfig } from "../core/config.ts";
import { getDb } from "../core/db.ts";
import { publicDemo } from "../demo/mode.ts";
import { fullSearches, listed, showcase as recordedShowcase } from "../demo/recorded.ts";
import { ensureWorker, listRuns } from "../discovery/runner.ts";
import { Landing, type Showcase } from "./ui/Landing.tsx";
import { fetchTopic, type TrendRepo } from "../discovery/trendshift.ts";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (publicDemo()) {
    const demo = { full: fullSearches, listed: listed.map((l) => ({ id: l.id, idea: l.idea, found: l.found.length })) };
    return <Landing showcase={recordedShowcase as unknown as Showcase} usable={false} semantic={false} modeLine="" recent={[]} demo={demo} />;
  }
  const config = describeConfig();
  ensureWorker(getDb);
  const db = await getDb();
  const runs = await listRuns(db, 6);
  // Real, changing content on the home page: what is rising on Trendshift right now (cached hourly).
  let rising: TrendRepo[] = [];
  if (config.ok && config.mode === "live") {
    const lists = await Promise.all(["ai-agent", "ui-components", "mcp"].map((t) => fetchTopic(db, t).catch(() => [] as TrendRepo[])));
    const seen = new Set<string>();
    rising = lists
      .flat()
      .filter((r) => !seen.has(r.repo) && seen.add(r.repo))
      .sort((a, b) => b.stars - a.stars)
      .slice(0, 6);
  }
  const showcase = existsSync("fixtures/recorded/showcase.json") ? (JSON.parse(readFileSync("fixtures/recorded/showcase.json", "utf8")) as Showcase) : null;
  const modeLine = !config.ok
    ? `Setup needed: ${config.missing.join(", ")}`
    : config.mode === "fixture"
      ? "Demo mode: replays a recorded search"
      : `Live on public GitHub · ${config.model}`;
  return (
    <Landing
      showcase={showcase}
      usable={config.ok}
      semantic={config.ok && config.mode === "live" && !String(config.model).includes("deterministic")}
      modeLine={modeLine}
      rising={rising}
      recent={runs.map((r) => ({ id: r.id, idea: r.idea, status: r.status, createdAt: r.createdAt }))}
    />
  );
}
