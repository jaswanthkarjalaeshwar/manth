import { getDb } from "../../core/db.ts";
import { describeConfig } from "../../core/config.ts";
import { countGraph } from "../../graph/store.ts";
import { ensureWorker } from "../../discovery/runner.ts";
import { opsRows } from "../../ops/metrics.ts";
import { DeleteRun } from "../ui/DeleteRun.tsx";

export const dynamic = "force-dynamic";

const n = (v: number | null, suffix = "") => (v === null ? "–" : `${v}${suffix}`);

export default async function Ops() {
  ensureWorker(getDb);
  const db = await getDb();
  const rows = await opsRows(db, 50);
  const graph = await countGraph(db);
  const cfg = describeConfig();
  const done = rows.filter((r) => ["completed", "partial", "failed", "cancelled"].includes(r.status));
  const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : null);
  const live = done.filter((r) => r.mode === "live");
  return (
    <div className="entry">
      <header className="entry-top">
        <a className="wordmark" href="/">manth</a>
        <span className="small muted">Operations · local</span>
      </header>
      <main className="ops">
        <h1>Operations</h1>
        <p className="lede">Every number below is computed from stored runs and events on this machine. Formulas are in docs/OPERATIONS.md. Nothing here is sent anywhere.</p>

        <dl className="ops-summary">
          <div><dt>Mode</dt><dd>{cfg.ok ? `${cfg.mode} · ${cfg.model}` : "misconfigured"}</dd></div>
          <div><dt>Runs (last 50)</dt><dd className="num">{rows.length} · {live.length} live</dd></div>
          <div><dt>Failed or partial</dt><dd className="num">{done.filter((r) => r.status === "failed" || r.status === "partial").length}</dd></div>
          <div><dt>Median run time, live</dt><dd className="num">{n(med(live.flatMap((r) => (r.durationS === null ? [] : [r.durationS]))), "s")}</dd></div>
          <div><dt>Median first verified part, live</dt><dd className="num">{n(med(live.flatMap((r) => (r.firstVerifiedS === null ? [] : [r.firstVerifiedS]))), "s")}</dd></div>
          <div><dt>Public graph cache</dt><dd className="num">{graph.repos} repos · {graph.devs} developers · {graph.edges} edges</dd></div>
        </dl>

        <div className="ops-scroll">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Started</th><th>Idea</th><th>Mode</th><th>Strategy</th><th>Outcome</th>
                <th className="r">Time</th><th className="r">First verified</th><th className="r">Parts</th><th className="r">Via contributor</th>
                <th className="r">Saved / rejected</th><th className="r">GitHub</th><th className="r">Model calls</th><th className="r">Tokens</th><th className="r">Rejected tool calls</th><th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="num nowrap">{new Date(r.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                  <td><a href={`/runs/${r.id}`}>{r.idea}</a></td>
                  <td>{r.mode}</td>
                  <td className="mono small">{r.strategy}</td>
                  <td>{r.status}{r.error ? <span className="muted small"> · {r.error}</span> : null}</td>
                  <td className="r num">{n(r.durationS, "s")}</td>
                  <td className="r num">{n(r.firstVerifiedS, "s")}</td>
                  <td className="r num">{r.parts}</td>
                  <td className="r num">{r.viaGraph}</td>
                  <td className="r num">{r.saved} / {r.rejected}</td>
                  <td className="r num">{r.githubRequests}</td>
                  <td className="r num">{r.modelCalls}</td>
                  <td className="r num">{r.reportedTokens ?? "–"}</td>
                  <td className="r num">{r.rejectedToolCalls}</td>
                  <td>{["queued", "running"].includes(r.status) ? null : <DeleteRun id={r.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 16 }}>
          Deleting a run removes its idea, capabilities, events, evidence and decisions. Public GitHub facts in the graph cache stay. Set MANTH_RETENTION_DAYS to delete old runs automatically.
        </p>
      </main>
    </div>
  );
}
