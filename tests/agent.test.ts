// Agent service parity, scoping and validation.
import { describe, expect, it } from "vitest";
import * as svc from "../src/agent/service.ts";
import { openDb } from "../src/core/db.ts";
import { fixtureTransport } from "../src/github/client.ts";
import { createRun, getRunView, processNext } from "../src/discovery/runner.ts";
import { MEMORY_IDEA, memoryReq, syntheticFixture, testCfg } from "./helpers.ts";

async function setup() {
  const db = await openDb("memory");
  const cfg = testCfg();
  const a = await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq("req_a")] }, cfg);
  await processNext(db, { transport: fixtureTransport(syntheticFixture()), cfg });
  const b = await createRun(db, { idea: MEMORY_IDEA, requirements: [memoryReq("req_b")] }, cfg);
  await processNext(db, { transport: fixtureTransport(syntheticFixture()), cfg });
  return { db, a: a.id, b: b.id };
}

describe("agent service", () => {
  it("returns the same parts and pinned evidence the UI renders", async () => {
    const { db, a } = await setup();
    const ui = (await getRunView(db, a))!;
    const r = await svc.results(db, a);
    expect(r.items.map((p) => p.repository)).toEqual(ui.recommendations.map((x) => x.repoFullName));
    const uiUrls = ui.recommendations.flatMap((x) => x.evidenceIds.map((id) => ui.evidence.find((e) => e.id === id)!.url));
    expect(r.items.flatMap((p) => p.evidence.map((e) => e.url))).toEqual(uiUrls);
    expect(r.items[0]!.partNo).toBe("A-1");
    expect(JSON.stringify(r)).not.toMatch(/token|api[_-]?key|ghp_|sk-/i);
    await db.close();
  });
  it("paginates with a cursor", async () => {
    const { db, a } = await setup();
    const p1 = await svc.results(db, a, { limit: 1 });
    expect(p1.items.length).toBe(1);
    expect(p1.nextCursor).toBe("1");
    const p2 = await svc.results(db, a, { limit: 1, cursor: p1.nextCursor! });
    expect(p2.items[0]!.partId).not.toBe(p1.items[0]!.partId);
    await expect(svc.results(db, a, { cursor: "-3" })).rejects.toMatchObject({ code: "invalid" });
    await db.close();
  });
  it("scopes evidence and parts to their discovery; invalid ids are typed errors", async () => {
    const { db, a, b } = await setup();
    const evA = (await svc.results(db, a)).items[0]!.evidence[0]!.evidenceId;
    expect((await svc.evidence(db, a, evA)).evidence.id).toBe(evA);
    await expect(svc.evidence(db, b, evA)).rejects.toMatchObject({ code: "not_found" });
    await expect(svc.status(db, "../../etc")).rejects.toMatchObject({ code: "invalid" });
    await expect(svc.status(db, "run_0000000000000000")).rejects.toMatchObject({ code: "not_found" });
    await expect(svc.evidence(db, a, "ev_<script>")).rejects.toMatchObject({ code: "invalid" });
    const partsB = (await svc.results(db, b)).items.map((p) => p.partId);
    await expect(svc.compare(db, a, partsB)).rejects.toMatchObject({ code: "not_found" });
    await expect(svc.compare(db, a, ["rec_1"])).rejects.toMatchObject({ code: "invalid" });
    await db.close();
  });
  it("compares, briefs, discovers idempotently and cancels", async () => {
    const { db, a } = await setup();
    const ids = (await svc.results(db, a)).items.map((p) => p.partId);
    const c = await svc.compare(db, a, ids.slice(0, 2));
    expect(c.rows.find((r) => r.field === "capability")!.same).toBe(true);
    expect((await svc.brief(db, a)).markdown).toContain("FIXTURE MODE");
    expect((await svc.brief(db, a, "json")).schema).toBe("manth.v1");
    const d1 = await svc.discover(db, { idea: MEMORY_IDEA, idempotencyKey: "agent-key-1" });
    const d2 = await svc.discover(db, { idea: MEMORY_IDEA, idempotencyKey: "agent-key-1" });
    expect(d2).toMatchObject({ discoveryId: d1.discoveryId, created: false });
    expect((await svc.cancel(db, d1.discoveryId)).status).toBe("cancelled");
    await expect(svc.discover(db, { idea: "short" })).rejects.toMatchObject({ code: "invalid" });
    await db.close();
  });
});
