import { loadConfig } from "../src/core/config.ts";
import { openDb } from "../src/core/db.ts";
import { createRun, getRunView, processNext } from "../src/discovery/runner.ts";
const cfg = loadConfig();
for (const idea of ["A zqxvbl flurbnik wobbitron for snarfling glimbo quoxels", "a ui repository to make non AI slop"]) {
  const db = await openDb("memory");
  const { id } = await createRun(db, { idea }, cfg);
  await processNext(db, { cfg });
  const v = (await getRunView(db, id))!;
  console.log(`\n"${idea}"\n  status ${v.run.status} | parts ${v.recommendations.length} | GitHub ${v.run.usage.githubRequests} | model ${v.run.usage.modelCalls}`);
  console.log(`  message: ${v.run.error ?? "none"}`);
  console.log(`  capabilities: ${v.requirements.map((r) => r.capability).join(" · ") || "none"}`);
  await db.close();
}
