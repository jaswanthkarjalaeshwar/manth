"use client";
import { useEffect, useRef, useState } from "react";
import type { Evidence } from "../../core/contracts.ts";
import { IconClose, IconCopy, IconExpand, IconExternal } from "./icons.tsx";

const KIND_TEXT: Record<Evidence["sourceKind"], string> = {
  code: "Source code, read statically",
  test: "Test file, not run",
  docs: "Documentation claim",
  manifest: "Package manifest",
};

/** Renders a keyword as a <mark> inside a plain-text line. Never interprets markup. */
function markLine(line: string, keywords: string[]) {
  if (!keywords.length) return line;
  const re = new RegExp(`(${keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  const parts = line.split(re);
  return parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : p));
}

/** Wrapped continuation lines hang under the line's own indentation, plus two columns. */
function hang(line: string): React.CSSProperties {
  const lead = (line.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, "  ").length + 2;
  return { paddingLeft: `calc(12px + ${lead}ch)`, textIndent: `-${lead}ch` };
}

export function SourceViewer({ ev, keywords }: { ev: Evidence; keywords: string[] }) {
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);

  // O opens the wide view; Esc closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || document.querySelector("dialog[open]")) return;
      if (e.key === "o" && !e.metaKey && !e.ctrlKey) setExpanded(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (expanded && !d.open) d.showModal();
    if (!expanded && d.open) d.close();
  }, [expanded]);
  const lines = ev.excerpt.split("\n");
  const start = ev.lineStart ?? 1;
  const kw = keywords.map((k) => k.toLowerCase());
  const hits = lines.map((l) => kw.some((k) => l.toLowerCase().includes(k)));
  const hitCount = hits.filter(Boolean).length;
  const segs = ev.path.split("/");

  /* The public demo leaves out code from projects that name no license. */
  if (!ev.excerpt)
    return (
      <section className="src" aria-labelledby="src-h">
        <div className="src-head"><h3 id="src-h">Source</h3></div>
        <p className="small">This project names no license, so its code is not shown here. Manth read <span className="mono">{ev.path}</span>.</p>
        <a className="src-link small" href={/^https:\/\/github\.com\//.test(ev.url) ? ev.url : undefined} target="_blank" rel="noopener noreferrer">
          Open these exact lines on GitHub <IconExternal size={13} />
        </a>
      </section>
    );

  return (
    <section className="src" aria-labelledby="src-h">
      <div className="src-head">
        <h3 id="src-h">Source</h3>
        <span className="src-kind small muted">{KIND_TEXT[ev.sourceKind]}</span>
      </div>
      <div className="src-frame">
        <div className="src-bar">
          <span className="src-path mono" title={ev.path}>
            {segs.slice(0, -1).map((s, i) => <span key={i} className="muted">{s}/</span>)}
            <span>{segs.at(-1)}</span>
          </span>
          <span className="src-sha mono muted" title={ev.sha}>{ev.sha.slice(0, 7)}</span>
        </div>
        <div className="src-tools">
          <span className="small muted num">
            Lines {start}–{ev.lineEnd ?? start + lines.length - 1}
            {ev.symbol ? <> · <span className="mono">{ev.symbol}</span></> : null} · {hitCount} matching line{hitCount === 1 ? "" : "s"}
          </span>
          <span className="src-actions">
            <label className="check small"><input type="checkbox" checked={onlyMatches} onChange={(e) => setOnlyMatches(e.target.checked)} /> Matches</label>
            <label className="check small"><input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} /> Wrap</label>
            <button className="icon-btn" aria-label="Open wide view (O)" title="Wide view (O)" onClick={() => setExpanded(true)}><IconExpand /></button>
            <button
              className="icon-btn"
              aria-label="Copy excerpt"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(ev.excerpt);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                } catch {
                  /* clipboard unavailable */
                }
              }}
            >
              <IconCopy />
              <span className="sr-only" aria-live="polite">{copied ? "Copied" : ""}</span>
            </button>
          </span>
        </div>
        <div className={`code${wrap ? " wrap" : ""}`} role="region" aria-label={`Excerpt from ${ev.path}`} tabIndex={0}>
          <table>
            <tbody>
              {lines.map((l, i) =>
                onlyMatches && !hits[i] ? null : (
                  <tr key={i} className={hits[i] ? "hit" : ""}>
                    <td className="ln num" aria-hidden="true">{start + i}</td>
                    <td className="lc" style={hang(l)}>{markLine(l, keywords) || " "}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </div>
      <dialog ref={dlg} className="src-wide" aria-label={`${ev.path} at ${ev.sha.slice(0, 7)}`} onCancel={(e) => { e.preventDefault(); setExpanded(false); }} onClick={(e) => e.target === dlg.current && setExpanded(false)}>
        <header className="src-wide-head">
          <span className="mono">{ev.repoFullName} · {ev.path}</span>
          <span className="mono muted">{ev.sha.slice(0, 7)} · lines {start}–{ev.lineEnd ?? start + lines.length - 1}</span>
          <button className="icon-btn" onClick={() => setExpanded(false)} aria-label="Close wide view"><IconClose /></button>
        </header>
        <div className="code wide">
          <table>
            <tbody>
              {lines.map((l, i) =>
                onlyMatches && !hits[i] ? null : (
                  <tr key={i} className={hits[i] ? "hit" : ""}>
                    <td className="ln num" aria-hidden="true">{start + i}</td>
                    <td className="lc" style={hang(l)}>{markLine(l, keywords) || " "}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </dialog>
      <a className="src-link small" href={/^https:\/\/github\.com\//.test(ev.url) ? ev.url : undefined} target="_blank" rel="noopener noreferrer">
        Open these exact lines on GitHub <IconExternal size={13} />
      </a>
    </section>
  );
}
