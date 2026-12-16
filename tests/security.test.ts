// Negative tests at the application boundary. Complements the adapter/broker tests in discovery.test.ts.
import { describe, expect, it } from "vitest";
import { guard } from "../src/server/api.ts";
import { jsonCaller, ModelError } from "../src/model/provider.ts";
import { toMarkdown } from "../src/discovery/export.ts";
import { redact } from "../src/core/safety.ts";
import { z } from "zod";
import { openDb } from "../src/core/db.ts";
import { fixtureTransport } from "../src/github/client.ts";
import { createRun, getRunView, processNext } from "../src/discovery/runner.ts";
import { MEMORY_IDEA, memoryReq, syntheticFixture, testCfg } from "./helpers.ts";

const req = (url: string, headers: Record<string, string>, method = "GET") => new Request(url, { method, headers });

describe("local network boundary", () => {
  it("refuses non-loopback Host headers (DNS rebinding)", async () => {
    for (const host of ["evil.example", "192.168.1.5:3100", "localhost.evil.example", "127.0.0.1.nip.io:3100"]) {
      const r = guard(req("http://127.0.0.1:3100/api/runs", { host }));
      expect(r?.status, host).toBe(403);
    }
    for (const host of ["127.0.0.1:3100", "localhost:3100", "[::1]:3100"]) expect(guard(req("http://127.0.0.1:3100/api/runs", { host }))).toBeNull();
  });
  it("refuses cross-origin writes and oversized bodies", () => {
    expect(guard(req("http://127.0.0.1:3100/api/runs", { host: "127.0.0.1:3100", origin: "https://evil.example" }, "POST"), true)?.status).toBe(403);
    expect(guard(req("http://127.0.0.1:3100/api/runs", { host: "127.0.0.1:3100", origin: "null" }, "POST"), true)?.status).toBe(403);
    expect(guard(req("http://127.0.0.1:3100/api/runs", { host: "127.0.0.1:3100", "content-length": "999999" }, "POST"), true)?.status).toBe(413);
    expect(guard(req("http://127.0.0.1:3100/api/runs", { host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100" }, "POST"), true)).toBeNull();
  });
});

describe("model provider", () => {
  const leakyFetch = (status: number) =>
    (async () => new Response(JSON.stringify({ error: "bad key sk-THISSHOULDNEVERAPPEAR1234567890" }), { status })) as unknown as typeof fetch;
  it("never echoes provider error bodies (which can reflect credentials)", async () => {
    for (const status of [401, 429, 500]) {
      const call = jsonCaller({ provider: "openai", baseUrl: "http://x", name: "m", apiKey: "sk-THISSHOULDNEVERAPPEAR1234567890" }, leakyFetch(status));
      const err = await call({ system: "s", user: "u", schema: z.object({}) }).catch((e) => e);
      expect(err).toBeInstanceOf(ModelError);
      expect(String(err.message)).not.toMatch(/sk-THIS/);
    }
  });
  it("rejects model output that does not match the schema, after one retry", async () => {
    let n = 0;
    const f = (async () => {
      n++;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"unexpected": true}' } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const call = jsonCaller({ provider: "openai", baseUrl: "http://x", name: "m", apiKey: null }, f);
    await expect(call({ system: "s", user: "u", schema: z.object({ picks: z.array(z.string()) }) })).rejects.toThrow();
    expect(n).toBe(2);
  });
});

describe("rendering and export", () => {
  it("escapes markup in exported Markdown and keeps only pinned github links", async () => {
    const hostile = "export const x = '<img src=x onerror=alert(1)>';\n// memory recall agent\n".repeat(4);
    const db = await openDb("memory");
    const cfg = testCfg();
    const { id } = await createRun(db, { idea: `<img src=x onerror=alert(1)> <script>alert(1)</script> ${MEMORY_IDEA}`, requirements: [memoryReq()] }, cfg);
    await processNext(db, { transport: fixtureTransport(syntheticFixture({ seedFile: hostile })), cfg });
    const md = toMarkdown((await getRunView(db, id))!);
    expect(md).toContain("onerror"); // the hostile text is present...
    expect(md).not.toMatch(/(^|[^\\])<(img|script)/m); // ...but every "<" is escaped, so it renders as text
    for (const m of md.matchAll(/\]\((https?:[^)]+)\)/g)) expect(m[1]).toMatch(/^https:\/\/github\.com\//);
    await db.close();
  });
  it("redacts secret-like strings before they reach prompts, logs or display", () => {
    const s = redact(`const key = "AKIAABCDEFGHIJKLMNOP"; token: 'ghp_${"x".repeat(36)}'`);
    expect(s).not.toMatch(/AKIAABCD|ghp_x/);
  });
});
