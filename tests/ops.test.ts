// Quotas, deletion and retention.
import { describe, expect, it } from "vitest";
import { openDb } from "../src/core/db.ts";
import { fixtureTransport } from "../src/github/client.ts";
import { createRun, processNext } from "../src/discovery/runner.ts";
import { countGraph } from "../src/graph/store.ts";
import { deleteRun, opsRows, purgeOlderThan, quotaRefusal } from "../src/ops/metrics.ts";
import { MEMORY_IDEA, memoryReq, syntheticFixture, testCfg } from "./helpers.ts";

describe("operations", () => {
  it("quota refuses when too many runs are queued or started this hour", async () => {
    const db = await openDb("memory");
    const cfg = testCfg();
    expect(await quotaRefusal(db, { MANTH_MAX_QUEUED: "2" })).toBeNull();
    await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq("q1")] }, cfg);
    await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq("q2")] }, cfg);
    expect(await quotaRefusal(db, { MANTH_MAX_QUEUED: "2" })).toMatch(/already queued or running/);
    expect(await quotaRefusal(db, { MANTH_MAX_QUEUED: "9", MANTH_MAX_RUNS_PER_HOUR: "2" })).toMatch(/last hour/);
    await db.close();
  });
  it("deleting a run removes its private records and keeps public graph facts", async () => {
    const db = await openDb("memory");
    const cfg = testCfg();
    const { id } = await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq()] }, cfg);
    await processNext(db, { transport: fixtureTransport(syntheticFixture()), cfg });
    const before = await countGraph(db);
    expect((await opsRows(db))[0]).toMatchObject({ id, status: "completed", parts: 2, viaGraph: 1 });
    expect(await deleteRun(db, id)).toBe(true);
    for (const t of ["runs", "run_events", "requirements", "recommendations", "evidence"]) {
      const [r] = await db.query<{ n: number }>(`SELECT count(*)::int n FROM ${t}`);
      expect(r!.n, t).toBe(0);
    }
    expect(await countGraph(db)).toEqual(before);
    expect(await deleteRun(db, id)).toBe(false);
    await db.close();
  });
  it("retention purges only old, finished runs", async () => {
    const db = await openDb("memory");
    const cfg = testCfg();
    const old = await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq("o")] }, cfg);
    await db.query("UPDATE runs SET status = 'completed', created_at = now() - interval '40 days' WHERE id = $1", [old.id]);
    const recent = await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq("r")] }, cfg);
    expect(await purgeOlderThan(db, 30)).toBe(1);
    expect((await db.query("SELECT id FROM runs")).map((r: any) => r.id)).toEqual([recent.id]);
    await db.close();
  });
});
