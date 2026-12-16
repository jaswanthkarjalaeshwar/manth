"use client";
import { useEffect, useRef, useState } from "react";
import { IconClose, PinMark } from "./icons.tsx";
import { KIND, USE_TEXT, ago, fmtDate, safeHref, type Part } from "./Workspace.tsx";

type Row = { label: string; value: (p: Part) => React.ReactNode; key: (p: Part) => string; mono?: boolean };

const ROWS: Row[] = [
  { label: "Section", value: (p) => p.req.capability, key: (p) => p.req.id },
  { label: "What the source shows", value: (p) => p.rec.claim, key: (p) => p.rec.claim },
  { label: "Use", value: (p) => <><strong className="use-word">{p.rec.useMode}.</strong> {USE_TEXT[p.rec.useMode]}</>, key: (p) => p.rec.useMode },
  { label: "License", value: (p) => p.rec.license ?? "None detected", key: (p) => p.rec.license ?? "" },
  { label: "Language", value: (p) => p.repo?.language ?? "Unknown", key: (p) => p.repo?.language ?? "" },
  { label: "Last push", value: (p) => <>{fmtDate(p.repo?.pushedAt)} <span className="muted">({ago(p.repo?.pushedAt)})</span></>, key: (p) => (p.repo?.pushedAt ?? "").slice(0, 10) },
  { label: "Stars", value: (p) => (p.repo ? p.repo.stars.toLocaleString("en-US") : "Unknown"), key: (p) => String(p.repo?.stars ?? "") },
  { label: "Evidence", value: (p) => <><PinMark filled={p.rec.verification === "source-verified"} /> {p.ev ? KIND[p.ev.sourceKind] : "None"}</>, key: (p) => p.ev?.sourceKind ?? "" },
  { label: "File", value: (p) => (p.ev ? <a href={safeHref(p.ev.url)} target="_blank" rel="noopener noreferrer">{p.ev.path}</a> : "None"), key: (p) => p.ev?.path ?? "", mono: true },
  {
    label: "Source lines",
    value: (p) => (p.ev ? <pre className="cmp-code">{p.ev.excerpt.split("\n").filter((l) => p.req.keywords.some((k) => l.toLowerCase().includes(k))).slice(0, 6).join("\n") || p.ev.excerpt.split("\n").slice(0, 6).join("\n")}</pre> : "None"),
    key: (p) => p.ev?.id ?? "",
  },
  { label: "Symbol", value: (p) => p.ev?.symbol ?? "None found", key: (p) => p.ev?.symbol ?? "", mono: true },
  { label: "Found by", value: (p) => (p.rec.discoveredVia === "graph" ? p.rec.lineage.slice(1, 3).map((s) => s.label).join(", then ") : p.rec.lineage[0]?.label), key: (p) => p.rec.discoveredVia },
  { label: "Caveats", value: (p) => (p.rec.caveats.length ? <ul className="limits">{p.rec.caveats.map((c, i) => <li key={i}>{c}</li>)}</ul> : "None recorded"), key: (p) => p.rec.caveats.join("|") },
];

export function CompareSheet({ parts, onClose, onOpen }: { parts: Part[]; onClose: () => void; onOpen: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [diffOnly, setDiffOnly] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener("cancel", onCancel);
    return () => d.removeEventListener("cancel", onCancel);
  }, [onClose]);

  const rows = ROWS.map((r) => ({ ...r, same: new Set(parts.map(r.key)).size === 1 }));
  const shown = diffOnly ? rows.filter((r) => !r.same) : rows;

  return (
    <dialog ref={ref} className="compare" aria-labelledby="cmp-h" style={{ ["--n" as string]: parts.length }}>
      <header className="compare-head">
        <h2 id="cmp-h">Compare {parts.length} parts</h2>
        <label className="check small"><input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} /> Differences only</label>
        <button className="icon-btn" onClick={onClose} aria-label="Close compare"><IconClose /></button>
      </header>
      <div className="compare-scroll">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Field</span></th>
              {parts.map((p) => (
                <th scope="col" key={p.rec.id}>
                  <span className="cmp-title"><span className="title-no">{p.no}</span><button className="part-name" onClick={() => onOpen(p.rec.id)}>{p.rec.repoFullName}</button></span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.label} className={r.same ? "same" : "diff"}>
                <th scope="row">
                  {r.label}
                  {r.same && <span className="same-tag">Same</span>}
                </th>
                {parts.map((p) => (
                  <td key={p.rec.id} className={r.mono ? "mono-cell" : ""}>{r.value(p)}</td>
                ))}
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={parts.length + 1} className="muted">These parts match on every field shown.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="compare-foot small muted">Rows that differ are set in full ink; identical rows are muted. Select a repository name to open its spec sheet.</p>
    </dialog>
  );
}
