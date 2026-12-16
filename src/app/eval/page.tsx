"use client";
// Blind relevance labelling for the evaluation. Results from the keyword baseline and from Manth are merged,
// de-duplicated and shuffled per idea, with no system shown, so the labels cannot favour either one.
import { useCallback, useEffect, useMemo, useState } from "react";

type Row = { case: string; system: string; rank: number; repo: string; capability: string; via: string; fit: string; url: string; claim: string };
type Case = { id: string; idea: string; expect: string; tags: string[] };
type Data = { stamp: string; results: { rows: Row[]; cases: string[] }; dataset: Case[]; labels: Record<string, 0 | 1 | 2> };

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const LABELS = [
  { v: 2 as const, text: "Relevant", key: "2" },
  { v: 1 as const, text: "Partly", key: "1" },
  { v: 0 as const, text: "Not relevant", key: "0" },
];

export default function EvalLabelling() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ci, setCi] = useState(0);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    fetch("/api/eval")
      .then(async (r) => (r.ok ? r.json() : Promise.reject((await r.json()).error)))
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);

  const cases = useMemo(() => (data ? data.dataset.filter((c) => data.results.cases.includes(c.id)) : []), [data]);
  const items = useCallback(
    (caseId: string) => {
      if (!data) return [];
      const seen = new Map<string, Row>();
      for (const r of data.results.rows.filter((x) => x.case === caseId)) {
        const prev = seen.get(r.repo);
        // Prefer the row that carries a pinned code link, so the labeller can check the evidence.
        if (!prev || (!prev.url.includes("/blob/") && r.url.includes("/blob/"))) seen.set(r.repo, r);
      }
      return [...seen.values()].sort((a, b) => hash(caseId + a.repo) - hash(caseId + b.repo));
    },
    [data],
  );

  const total = cases.reduce((n, c) => n + items(c.id).length, 0);
  const done = data ? Object.keys(data.labels).length : 0;
  const c = cases[ci];
  const list = c ? items(c.id) : [];

  async function label(repo: string, v: 0 | 1 | 2 | null) {
    if (!data || !c) return;
    const key = `${c.id}|${repo}`;
    setData({ ...data, labels: v === null ? Object.fromEntries(Object.entries(data.labels).filter(([k]) => k !== key)) : { ...data.labels, [key]: v } });
    await fetch("/api/eval", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stamp: data.stamp, key, label: v }) });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      const row = list[focus];
      if (["0", "1", "2"].includes(e.key) && row) {
        void label(row.repo, Number(e.key) as 0 | 1 | 2);
        setFocus((f) => Math.min(list.length - 1, f + 1));
      } else if (e.key === "ArrowDown" || e.key === "j") setFocus((f) => Math.min(list.length - 1, f + 1));
      else if (e.key === "ArrowUp" || e.key === "k") setFocus((f) => Math.max(0, f - 1));
      else if (e.key === "ArrowRight" || e.key === "n") (setCi((i) => Math.min(cases.length - 1, i + 1)), setFocus(0));
      else if (e.key === "ArrowLeft" || e.key === "p") (setCi((i) => Math.max(0, i - 1)), setFocus(0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (error) return <main className="ev"><h1>Evaluation</h1><p className="ev-note">{error}</p></main>;
  if (!data || !c) return <main className="ev"><h1>Evaluation</h1><p className="ev-note">Loading…</p></main>;

  return (
    <main className="ev">
      <header className="ev-head">
        <a href="/" className="lp-logo ev-logo"><span className="lp-mark" aria-hidden="true">m</span>manth</a>
        <div className="ev-progress" aria-label={`${done} of ${total} labelled`}>
          <span style={{ width: `${total ? (100 * done) / total : 0}%` }} />
        </div>
        <span className="ev-count num">{done} / {total} labelled</span>
      </header>

      <nav className="ev-cases" aria-label="Ideas">
        {cases.map((x, i) => {
          const its = items(x.id);
          const n = its.filter((r) => data.labels[`${x.id}|${r.repo}`] !== undefined).length;
          return (
            <button key={x.id} aria-current={i === ci} className={n === its.length && its.length ? "is-done" : ""} onClick={() => (setCi(i), setFocus(0))}>
              <span className="num">{x.id}</span>
              <span className="ev-case-n num">{n}/{its.length}</span>
            </button>
          );
        })}
      </nav>

      <section className="ev-case">
        <p className="ev-id num">{c.id} · {c.tags.join(", ")}</p>
        <h1 className="ev-idea">“{c.idea}”</h1>
        <p className="ev-expect"><strong>A relevant result is:</strong> {c.expect}</p>
        <p className="ev-note">Results from both systems, mixed and unlabelled. Judge each one against the idea, not its popularity.</p>
        {list.length === 0 && <p className="ev-note">Neither system returned anything for this idea.</p>}
        <ol className="ev-list">
          {list.map((r, i) => {
            const v = data.labels[`${c.id}|${r.repo}`];
            return (
              <li key={r.repo} className={`${i === focus ? "is-focus" : ""}${v !== undefined ? " is-labelled" : ""}`} onClick={() => setFocus(i)}>
                <img src={`/api/img?avatar=${encodeURIComponent(r.repo.split("/")[0]!)}`} alt="" width={32} height={32} loading="lazy" />
                <div className="ev-main">
                  <a href={`https://github.com/${r.repo}`} target="_blank" rel="noopener noreferrer">{r.repo}</a>
                  <p>{r.claim || "No description."}</p>
                  {r.url.includes("/blob/") && <a className="ev-code" href={r.url} target="_blank" rel="noopener noreferrer">Open the code it was judged on</a>}
                </div>
                <div className="ev-btns" role="group" aria-label={`Label ${r.repo}`}>
                  {LABELS.map((l) => (
                    <button key={l.v} aria-pressed={v === l.v} className={`ev-b ev-b${l.v}`} onClick={(e) => (e.stopPropagation(), label(r.repo, v === l.v ? null : l.v))}>
                      {l.text} <kbd>{l.key}</kbd>
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="ev-nav">
          <button className="btn" disabled={ci === 0} onClick={() => (setCi(ci - 1), setFocus(0))}>Previous idea</button>
          <span className="ev-note">Keys: <kbd>2</kbd> <kbd>1</kbd> <kbd>0</kbd> label and move down · <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>N</kbd>/<kbd>P</kbd> next or previous idea</span>
          <button className="btn btn-primary" disabled={ci === cases.length - 1} onClick={() => (setCi(ci + 1), setFocus(0))}>Next idea</button>
        </div>
      </section>
      <p className="ev-note ev-foot">When done, run <code>npm run eval:score -- eval/results/{data.stamp}</code> for Precision@5 per system.</p>
    </main>
  );
}
