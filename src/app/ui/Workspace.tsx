"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Evidence, Recommendation, Repository, Requirement } from "../../core/contracts.ts";
import type { RunView } from "../../discovery/runner.ts";
import { CommandPalette, type Command } from "./CommandPalette.tsx";
import { CompareSheet } from "./CompareSheet.tsx";
import { IconArrowLeft, IconChevronDown, IconClose, IconCompare, IconExternal, IconSearch, IconSort, PinMark } from "./icons.tsx";
import { SourceViewer } from "./SourceViewer.tsx";
import { HelpButton } from "./Help.tsx";
import { PartCard } from "./PartCard.tsx";
import { PressRipple } from "./motion.tsx";
import { USE_WORDS, healthWords, licenseWords, plainFor, verdictFor } from "./plain.ts";

export const TERMINAL = new Set(["completed", "partial", "failed", "cancelled"]);
const STATE: Record<string, string> = {
  queued: "Queued",
  running: "Discovering",
  completed: "Complete",
  partial: "Partial",
  failed: "Failed",
  cancelled: "Cancelled",
};
export const USE_TEXT: Record<Recommendation["useMode"], string> = {
  install: "Permissive license, maintained, ships a package manifest. Depend on it.",
  adapt: "Permissive license. Lift the relevant module rather than depending on the whole project.",
  study: "License unknown or restrictive. Read it for the approach; do not copy code.",
  build: "Build it yourself.",
};
export const KIND: Record<Evidence["sourceKind"], string> = { code: "Source", test: "Test", docs: "Docs", manifest: "Manifest" };
export const safeHref = (u: string) => (/^https:\/\/github\.com\//.test(u) ? u : undefined);
export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Unknown";
export const ago = (iso: string | null | undefined) => {
  if (!iso) return "unknown";
  const d = (Date.now() - Date.parse(iso)) / 864e5;
  if (d < 1) return "today";
  if (d < 31) return `${Math.round(d)}d ago`;
  if (d < 365) return `${Math.round(d / 30.4)}mo ago`;
  return `${(d / 365).toFixed(1)}y ago`;
};

export type Part = {
  rec: Recommendation;
  no: string;
  req: Requirement;
  ev: Evidence | undefined;
  repo: Repository | undefined;
};

type SortKey = "rank" | "pushed" | "stars" | "license";

export function Workspace({ initial, demo = false }: { initial: RunView; demo?: boolean }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [section, setSection] = useState<string | "all">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [ticks, setTicks] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [palette, setPalette] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "rank", dir: "asc" });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Requirement[]>(initial.requirements);
  const [newCap, setNewCap] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState("");
  const [announce, setAnnounce] = useState("");
  const [showActivity, setShowActivity] = useState(!TERMINAL.has(initial.run.status));
  const [filter, setFilter] = useState<"all" | "saved" | "graph">("all");
  // Reading level: Plain for anyone, Technical for engineers. Remembered on this machine.
  const [level, setLevel] = useState<"plain" | "technical">("plain");
  useEffect(() => {
    const v = window.localStorage.getItem("manth.level");
    if (v === "technical" || v === "plain") setLevel(v);
  }, []);
  const chooseLevel = (v: "plain" | "technical") => {
    setLevel(v);
    window.localStorage.setItem("manth.level", v);
  };
  const tabsRef = useRef<HTMLDivElement>(null);
  const [ink, setInk] = useState({ x: 0, w: 0 });
  const sheetRef = useRef<HTMLElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  const { run } = view;
  const live = !TERMINAL.has(run.status);

  // Poll while the run is live; announce only the finish.
  useEffect(() => {
    if (!live) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/runs/${run.id}`, { cache: "no-store" });
        if (!res.ok) throw new Error("Lost contact with the local server.");
        const next = (await res.json()) as RunView;
        if (stop) return;
        setView((prev) => {
          if (TERMINAL.has(next.run.status) && !TERMINAL.has(prev.run.status)) {
            setAnnounce(`${STATE[next.run.status]}. ${next.recommendations.length} parts found.`);
            setShowActivity(false);
          }
          return next;
        });
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    };
    const t = setInterval(tick, 900);
    tick();
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [live, run.id]);

  const active = useMemo(() => view.requirements.filter((r) => r.status === "active"), [view.requirements]);
  const evidence = useMemo(() => new Map(view.evidence.map((e) => [e.id, e])), [view.evidence]);

  // Catalog numbering: section letter + rank. Stable for a run.
  const parts: Part[] = useMemo(
    () =>
      active.flatMap((req, i) =>
        view.recommendations
          .filter((r) => r.requirementId === req.id)
          .map((rec) => ({
            rec,
            req,
            no: `${String.fromCharCode(65 + i)}-${rec.rank}`,
            ev: evidence.get(rec.evidenceIds[0]!),
            repo: view.repos?.[rec.repoFullName],
          })),
      ),
    [active, view.recommendations, view.repos, evidence],
  );
  const byId = useMemo(() => new Map(parts.map((p) => [p.rec.id, p])), [parts]);
  const sorted = useCallback(
    (list: Part[]) => {
      const m = sort.dir === "asc" ? 1 : -1;
      return [...list].sort((a, b) => {
        if (sort.key === "pushed") return m * (Date.parse(a.repo?.pushedAt ?? "1970-01-01") - Date.parse(b.repo?.pushedAt ?? "1970-01-01"));
        if (sort.key === "stars") return m * ((a.repo?.stars ?? 0) - (b.repo?.stars ?? 0));
        if (sort.key === "license") return m * (a.rec.license ?? "~").localeCompare(b.rec.license ?? "~");
        return m * (a.rec.rank - b.rec.rank);
      });
    },
    [sort],
  );
  const visibleReqs = section === "all" ? active : active.filter((r) => r.id === section);
  const passes = useCallback(
    (p: Part) => filter === "all" || (filter === "saved" ? p.rec.decision === "saved" : p.rec.discoveredVia === "graph"),
    [filter],
  );
  const ordered = visibleReqs.flatMap((r) => sorted(parts.filter((p) => p.req.id === r.id && passes(p))));
  const nSaved = parts.filter((p) => p.rec.decision === "saved").length;
  const nGraph = parts.filter((p) => p.rec.discoveredVia === "graph").length;

  // The tab underline slides to the active tab.
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el) setInk({ x: el.offsetLeft, w: el.offsetWidth });
  }, [filter, nSaved, nGraph]);
  const sel = selected ? byId.get(selected) ?? null : null;

  // On wide screens the spec sheet is part of the first viewport: show the first part without moving focus.
  useEffect(() => {
    if (selected || !parts[0]) return;
    if (window.matchMedia("(min-width: 1200px)").matches) {
      setSelected(parts[0].rec.id);
      setSheetOpen(true);
    }
  }, [parts, selected]);

  const counts = useMemo(() => {
    const ev = view.events;
    return {
      searches: ev.filter((e) => e.kind === "search").length,
      hops: ev.filter((e) => e.kind === "edge_followed").length,
      files: ev.filter((e) => e.kind === "source_read").length,
      graph: view.recommendations.filter((r) => r.discoveredVia === "graph").length,
    };
  }, [view.events, view.recommendations]);
  const outsideFixture = run.mode === "fixture" && view.events.some((e) => e.summary.includes("Not in recorded fixture"));

  const say = useCallback((msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash((f) => (f === msg ? "" : f)), 2200);
  }, []);

  const open = useCallback((id: string) => {
    setSelected(id);
    setSheetOpen(true);
    lastFocus.current = document.activeElement as HTMLElement;
    if (window.matchMedia("(max-width: 1199px)").matches) setTimeout(() => sheetRef.current?.focus(), 30);
  }, []);
  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    lastFocus.current?.focus();
  }, []);
  const toggleTick = useCallback(
    (id: string) =>
      setTicks((t) => {
        if (t.includes(id)) return t.filter((x) => x !== id);
        if (t.length >= 3) {
          say("Compare holds three parts. Untick one first.");
          return t;
        }
        return [...t, id];
      }),
    [say],
  );

  async function decide(rec: Recommendation, decision: Recommendation["decision"]) {
    const next = rec.decision === decision ? "none" : decision;
    setView((v) => ({ ...v, recommendations: v.recommendations.map((r) => (r.id === rec.id ? { ...r, decision: next } : r)) }));
    /* The public demo keeps nothing. */
    if (demo) return say(next === "none" ? "Decision cleared" : `${next === "saved" ? "Saved" : "Rejected"} until you leave this page`);
    const res = await fetch(`/api/runs/${run.id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recommendationId: rec.id, decision: next }),
    });
    if (!res.ok) setError("Could not save that decision.");
    else say(next === "saved" ? `Saved ${rec.repoFullName}` : next === "rejected" ? `Rejected ${rec.repoFullName}` : "Decision cleared");
  }

  async function cancel() {
    const res = await fetch(`/api/runs/${run.id}/cancel`, { method: "POST" });
    if (!res.ok) setError("Could not cancel.");
  }

  async function copyJson() {
    try {
      const body = await fetch(`/api/runs/${run.id}/export?format=json`).then((r) => r.text());
      await navigator.clipboard.writeText(body);
      say("Copied JSON for an agent");
    } catch {
      setError("Clipboard is not available here. Use Export, then JSON.");
    }
  }

  async function rerun() {
    const reqs = draft.filter((r) => r.status === "active");
    if (!reqs.length) return setError("Keep at least one capability.");
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idea: run.idea, constraints: run.constraints, requirements: reqs, idempotencyKey: crypto.randomUUID() }),
    });
    const body = await res.json();
    if (!res.ok) return setError(body.error ?? "Could not start a new run.");
    router.push(`/runs/${body.id}`);
  }

  function addCap() {
    const text = newCap.trim();
    if (text.length < 3) return;
    const words = text.toLowerCase().replace(/[^a-z0-9 -]/g, " ").split(/\s+/).filter((w) => w.length > 2).slice(0, 4);
    setDraft((d) => [
      ...d,
      { id: `req_x${Date.now().toString(36)}`, capability: text.slice(0, 120), keywords: words.length ? words : [text.toLowerCase().slice(0, 40)], constraints: [], priority: "should", origin: "explicit", status: "active" },
    ]);
    setNewCap("");
  }

  // Keyboard: Ctrl/Cmd+K or / opens search; j/k or arrows move; x ticks; s saves; c compares; Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (palette || comparing || document.querySelector("dialog[open]")) return;
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      if (e.key === "Escape" && sheetOpen) return closeSheet();
      if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      const i = ordered.findIndex((p) => p.rec.id === selected);
      const cur = ordered[i];
      if (e.key === "x" && cur) return toggleTick(cur.rec.id);
      if (e.key === "s" && cur) return void decide(cur.rec, "saved");
      if (e.key === "c" && ticks.length >= 2) return setComparing(true);
      const dir = e.key === "ArrowDown" || e.key === "j" ? 1 : e.key === "ArrowUp" || e.key === "k" ? -1 : 0;
      if (!dir || !ordered.length || t.closest(".sheet")) return;
      e.preventDefault();
      const next = ordered[Math.min(ordered.length - 1, Math.max(0, i + dir))]!;
      setSelected(next.rec.id);
      setSheetOpen(true);
      document.getElementById(`part-${next.rec.id}`)?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const commands: Command[] = useMemo(() => {
    const list: Command[] = [];
    if (ticks.length >= 2) list.push({ id: "cmp", group: "Actions", label: `Compare ${ticks.length} ticked parts`, hint: "C", run: () => setComparing(true) });
    list.push(
      { id: "md", group: "Actions", label: "Export Markdown", run: () => (window.location.href = `/api/runs/${run.id}/export?format=md`) },
      { id: "json", group: "Actions", label: "Export JSON", run: () => (window.location.href = `/api/runs/${run.id}/export?format=json`) },
      { id: "copy", group: "Actions", label: "Copy JSON for an agent", run: copyJson },
      ...(demo ? [] : [{ id: "edit", group: "Actions" as const, label: "Edit capabilities and run again", run: () => { setDraft(view.requirements); setEditing(true); } }]),
      { id: "new", group: "Actions", label: demo ? "Other searches" : "New search", run: () => router.push("/") },
    );
    if (live) list.push({ id: "cancel", group: "Actions", label: "Cancel discovery", run: cancel });
    for (const r of active) list.push({ id: `sec-${r.id}`, group: "Sections", label: r.capability, run: () => setSection(r.id) });
    list.push({ id: "sec-all", group: "Sections", label: "All parts", run: () => setSection("all") });
    for (const p of parts)
      list.push({
        id: `p-${p.rec.id}`,
        group: "Parts",
        label: p.rec.repoFullName,
        hint: p.no,
        detail: p.req.capability,
        run: () => {
          setSection("all");
          open(p.rec.id);
          setTimeout(() => document.getElementById(`part-${p.rec.id}`)?.scrollIntoView({ block: "center" }), 40);
        },
      });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, active, ticks.length, live, run.id]);

  const c = run.constraints;
  const constraintText = [c.language ? `${c.language} only` : "Any language", c.license === "permissive" ? "permissive licenses" : "any license", c.excludeArchived ? "no archived repos" : "archived allowed"].join(" · ");

  const header = (key: SortKey, label: string, className = "") => {
    const on = sort.key === key;
    return (
      <th className={className} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button className="th-sort" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === "asc" ? "desc" : "asc") : key === "rank" || key === "license" ? "asc" : "desc" }))}>
          {label}
          <IconSort dir={on ? sort.dir : null} className={on ? "" : "dim"} />
        </button>
      </th>
    );
  };

  return (
    <div className="ws">
      <PressRipple />
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="manth, new search">manth</a>
        <nav className="crumbs" aria-label="Breadcrumb">
          <a href="/">Runs</a>
          <span aria-hidden="true">/</span>
          <span className="crumb-current" title={run.idea}>{run.idea}</span>
        </nav>
        <span className={`run-state state-${run.status}`}>
          <span className="dot" aria-hidden="true" />
          {STATE[run.status]}
        </span>
        <div className="topbar-actions">
          <button className="search-trigger" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K Meta+K" aria-label="Search parts and actions">
            <IconSearch />
            <span className="hide-md">Search parts and actions</span>
            <kbd className="hide-md">Ctrl K</kbd>
          </button>
          <div className="seg" role="group" aria-label="Reading level">
            <button aria-pressed={level === "plain"} onClick={() => chooseLevel("plain")}>Plain</button>
            <button aria-pressed={level === "technical"} onClick={() => chooseLevel("technical")}>Technical</button>
          </div>
          {live && <button className="btn" onClick={cancel}>Cancel</button>}
          {!demo && <button className="btn hide-sm" aria-expanded={editing} aria-controls="cap-edit" onClick={() => { setDraft(view.requirements); setEditing((x) => !x); }}>
            Edit capabilities
          </button>}
          <HelpButton />
          <details className="menu">
            <summary className="btn">Export <IconChevronDown size={14} /></summary>
            <div className="menu-pop" role="menu">
              <a role="menuitem" href={`/api/runs/${run.id}/export?format=md`} download>Markdown</a>
              <a role="menuitem" href={`/api/runs/${run.id}/export?format=json`} download>JSON</a>
              <button role="menuitem" onClick={copyJson}>Copy JSON for an agent</button>
            </div>
          </details>
        </div>
      </header>

      <div className={`runbar${live ? " is-live" : ""}`} aria-hidden="true">
        <span style={{ width: `${live ? Math.min(96, 8 + (Math.max(run.usage.githubRequests, view.events.at(-1)?.usage?.githubRequests ?? 0) / 80) * 88) : 100}%` }} />
      </div>
      <p className="modeline">
        {demo ? <><strong>Recorded.</strong> A real search of public GitHub from 16 December 2026.</> : run.mode === "fixture" ? <><strong>Fixture.</strong> Replaying a recorded public GitHub investigation, not a live search.</> : <><strong>Live.</strong> Public GitHub, read-only. Strategy {run.strategy}.</>}
        <span className="hide-sm"> {constraintText}.</span>
      </p>

      {/* While a run is live the sheet column is reserved, so completion fills it instead of reflowing the catalog. */}
      <div className={`panes${(sheetOpen && sel) || live ? " has-sheet" : ""}`}>
        <nav className="pane rail" aria-label="Catalog sections">
          <h2 className="rail-h">Sections</h2>
          <ul className="rail-list">
            <li>
              <button className="rail-btn" aria-current={section === "all"} onClick={() => setSection("all")}>
                <span className="rail-letter" aria-hidden="true" />
                <span className="rail-name">All parts</span>
                <span className="rail-count num">{parts.length}</span>
              </button>
            </li>
            {active.map((r, i) => {
              const n = parts.filter((p) => p.req.id === r.id).length;
              return (
                <li key={r.id}>
                  <button className="rail-btn" aria-current={section === r.id} onClick={() => setSection(r.id)}>
                    <span className="rail-letter" aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                    <span className="rail-name">
                      {r.capability}
                      <span className="rail-meta">{r.priority} · {r.origin}</span>
                    </span>
                    <span className="rail-count num">{TERMINAL.has(run.status) ? (n || "none") : n || "…"}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          {editing && (
            <div id="cap-edit" className="cap-edit">
              <p className="small muted">Changes start a new run with the same idea. This run stays as it is.</p>
              <ul>
                {draft.map((r) => (
                  <li key={r.id} className={r.status === "removed" ? "removed" : ""}>
                    <span>{r.capability}</span>
                    <button className="btn btn-quiet" onClick={() => setDraft((d) => d.map((x) => (x.id === r.id ? { ...x, status: x.status === "active" ? "removed" : "active" } : x)))}>
                      {r.status === "active" ? "Remove" : "Restore"}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="field">
                <label htmlFor="newcap">Add a capability</label>
                <input id="newcap" className="input" value={newCap} maxLength={120} placeholder="Vector index in Rust" onChange={(e) => setNewCap(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCap()} />
              </div>
              <div className="actions">
                <button className="btn" onClick={addCap} disabled={newCap.trim().length < 3}>Add</button>
                <button className="btn btn-primary" onClick={rerun}>Run again</button>
              </div>
            </div>
          )}

          <dl className="facts">
            <div><dt>Searches</dt><dd className="num">{counts.searches}</dd></div>
            <div><dt>Relationships followed</dt><dd className="num">{counts.hops}</dd></div>
            <div><dt>Source files read</dt><dd className="num">{counts.files}</dd></div>
            <div><dt>Found through contributors</dt><dd className="num">{counts.graph}</dd></div>
            <div><dt>GitHub requests</dt><dd className="num">{Math.max(run.usage.githubRequests, view.events.at(-1)?.usage?.githubRequests ?? 0)}</dd></div>
            {run.usage.modelCalls > 0 && <div><dt>Model calls</dt><dd className="num">{run.usage.modelCalls}</dd></div>}
          </dl>
          <ul className="legend small muted">
            <li><PinMark filled /> Read at a pinned commit</li>
            <li><PinMark filled={false} /> Documentation only</li>
          </ul>
        </nav>

        <main className={`pane catalog${ticks.length ? " has-tray" : ""}`} aria-label="Parts catalog">
          <p className="sr-only" aria-live="polite">{announce}</p>
          {error && <p className="notice" role="alert">{error}</p>}
          {run.error && <p className="notice">{run.error}</p>}
          {outsideFixture && <p className="notice">This idea goes beyond the recorded fixture, so some searches could not be replayed. Use the recorded example or switch to live mode.</p>}

          <div className="activity">
            <button className="activity-toggle" aria-expanded={showActivity} onClick={() => setShowActivity((s) => !s)}>
              <IconChevronDown size={14} className={showActivity ? "" : "rot"} />
              Activity <span className="muted num">{view.events.length}</span>
              {live && <span className="muted activity-last" key={view.events.length}>{view.events.at(-1)?.summary}</span>}
            </button>
            {showActivity && (
              <ol className="activity-log">
                {view.events.map((e) => (
                  <li key={e.seq}><span className="num muted">{String(e.seq + 1).padStart(2, "0")}</span><span>{e.summary}</span></li>
                ))}
              </ol>
            )}
          </div>

          {active.length > 0 && (
            <section className="summary" aria-labelledby="sum-h">
              <h2 id="sum-h">
                Your idea needs {active.length} building block{active.length === 1 ? "" : "s"}.{" "}
                {TERMINAL.has(run.status) && (
                  <span className="muted">
                    {(() => {
                      const v = active.map((r) => verdictFor(view.recommendations.filter((x) => x.requirementId === r.id), true));
                      const ready = v.filter((x) => x.tone === "ready" || x.tone === "adapt").length;
                      return ready === active.length ? "Existing projects cover all of them." : ready === 0 ? "None has a reusable project yet." : `${ready} can start from an existing project; ${active.length - ready} need building.`;
                    })()}
                  </span>
                )}
              </h2>
              <ol className="summary-list">
                {active.map((r, i) => {
                  const recs = view.recommendations.filter((x) => x.requirementId === r.id).sort((a, b) => a.rank - b.rank);
                  const v = verdictFor(recs, TERMINAL.has(run.status));
                  return (
                    <li key={r.id}>
                      <button onClick={() => { setSection("all"); document.getElementById(`h-${r.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                        <span className="sum-letter">{String.fromCharCode(65 + i)}</span>
                        <span className="sum-name">{r.capability}</span>
                        <span className={`verdict verdict-${v.tone}`}>{v.label}</span>
                        <span className="sum-detail muted">{v.detail}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {parts.length > 0 && (
            <div className="tabs" role="tablist" aria-label="Filter parts" ref={tabsRef}>
              {([
                ["all", "All parts", parts.length],
                ["saved", "Saved", nSaved],
                ["graph", "Found through contributors", nGraph],
              ] as const).map(([k, label, n]) => (
                <button key={k} role="tab" aria-selected={filter === k} className="tab" onClick={() => setFilter(k)}>
                  {label} <span className="num muted">{n}</span>
                </button>
              ))}
              <span className="tab-ink" aria-hidden="true" style={{ transform: `translateX(${ink.x}px)`, width: ink.w }} />
            </div>
          )}
          {filter !== "all" && ordered.length === 0 && (
            <div className="empty">
              <p>{filter === "saved" ? "Nothing saved yet." : "No part in this run came through a contributor."}</p>
              <p className="muted">{filter === "saved" ? "Select a part and press S, or use Save in its spec sheet." : "Every part here was found by search."}</p>
            </div>
          )}

          {visibleReqs.map((r) => {
            const letter = String.fromCharCode(65 + active.indexOf(r));
            const list = sorted(parts.filter((p) => p.req.id === r.id && passes(p)));
            if (filter !== "all" && !list.length) return null;
            const unc = view.uncovered.find((u) => u.requirementId === r.id);
            return (
              <section className="sec" key={r.id} aria-labelledby={`h-${r.id}`}>
                <header className="sec-head">
                  <span className="sec-letter" aria-hidden="true">{letter}</span>
                  <h2 id={`h-${r.id}`}>{r.capability}</h2>
                  {r.intent && <p className="sec-intent">{r.intent}</p>}
                  <span className="sec-meta">
                    {r.queries?.length ? <>Searched {r.queries.map((q) => `"${q}"`).join(", ")}</> : <>Matched on {r.keywords.join(", ")}</>} · {list.length ? `${list.length} part${list.length === 1 ? "" : "s"}` : TERMINAL.has(run.status) ? "no verified part" : "searching"}
                  </span>
                </header>
                {list.length > 0 && level === "plain" ? (
                  <div className="wc-grid">
                    {list.map((p, rowIdx) => (
                      <PartCard
                        key={p.rec.id}
                        p={p}
                        i={rowIdx}
                        selected={selected === p.rec.id}
                        ticked={ticks.includes(p.rec.id)}
                        onOpen={() => open(p.rec.id)}
                        onTick={() => toggleTick(p.rec.id)}
                        onSave={() => decide(p.rec, "saved")}
                      />
                    ))}
                  </div>
                ) : list.length > 0 ? (
                  <table className="spec">
                    <thead>
                      <tr>
                        <th className="c-tick"><span className="sr-only">Compare</span></th>
                        {header("rank", "Part", "c-no")}
                        <th className="c-repo">Repository and what the source shows</th>
                        <th className="c-ev">Evidence</th>
                        {header("license", "License", "c-lic")}
                        {header("pushed", "Last push", "c-push")}
                        <th className="c-use">Use</th>
                        <th className="c-via">Found by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((p, rowIdx) => {
                        const ticked = ticks.includes(p.rec.id);
                        const stale = !!p.repo?.pushedAt && Date.now() - Date.parse(p.repo.pushedAt) > 2 * 365 * 864e5;
                        return (
                          <tr
                            key={p.rec.id}
                            style={{ ["--i" as string]: rowIdx }}
                            className={[selected === p.rec.id ? "is-sel" : "", p.rec.decision === "rejected" ? "is-rej" : "", ticked ? "is-tick" : ""].join(" ")}
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest("input,a,button")) return;
                              open(p.rec.id);
                            }}
                          >
                            <td className="c-tick">
                              <input type="checkbox" checked={ticked} onChange={() => toggleTick(p.rec.id)} aria-label={`Compare ${p.rec.repoFullName}`} />
                            </td>
                            <td className="c-no mono">{p.no}</td>
                            <td className="c-repo">
                              <button id={`part-${p.rec.id}`} className="part-name" aria-pressed={selected === p.rec.id} onClick={() => open(p.rec.id)}>
                                {p.rec.repoFullName}
                              </button>
                              {p.rec.decision === "saved" && <span className="saved-tag">Saved</span>}
                              <span className="part-claim">{p.rec.claim}</span>
                              {p.rec.fit && <span className={`fit fit-${p.rec.fit}`}>{p.rec.fit === "strong" ? "Strong fit" : "Partial fit"}</span>}
                              {p.rec.discoveredVia === "graph" && (
                                <span className="via-note">Found through a contributor: {p.rec.lineage[1]?.label ?? "relationship"}</span>
                              )}
                            </td>
                            <td className="c-ev">
                              <span className="ev-line"><PinMark filled={p.rec.verification === "source-verified"} /> {p.ev ? KIND[p.ev.sourceKind] : "None"}</span>
                              {p.ev && <span className="mono ev-path" title={p.ev.path}>{p.ev.path.split("/").pop()}</span>}
                            </td>
                            <td className="c-lic">{p.rec.license ?? <span className="muted">None</span>}</td>
                            <td className={`c-push num${stale ? " stale" : ""}`} title={fmtDate(p.repo?.pushedAt)}>{ago(p.repo?.pushedAt)}</td>
                            <td className="c-use">{p.rec.useMode}</td>
                            <td className="c-via">{p.rec.discoveredVia === "graph" ? "Contributor" : p.rec.discoveredVia === "trend" ? "Trendshift" : "Search"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : TERMINAL.has(run.status) ? (
                  <div className="empty">
                    <p>No verified part for this capability.</p>
                    <p className="muted">{unc?.reason ?? "Nothing was inspected."} Build it yourself, or edit the capability and run again.</p>
                  </div>
                ) : (
                  <div className="skeleton" aria-hidden="true"><span /><span /><span /></div>
                )}
              </section>
            );
          })}

          {view.excluded.length > 0 && (
            <p className="small muted excluded">Excluded by your constraints: {view.excluded.map((x) => `${x.repo} (${x.reason})`).join("; ")}.</p>
          )}
          <p className="kbd-help small muted hide-sm">
            <kbd>J</kbd> <kbd>K</kbd> move <span aria-hidden="true">·</span> <kbd>X</kbd> tick for compare <span aria-hidden="true">·</span> <kbd>S</kbd> save <span aria-hidden="true">·</span> <kbd>C</kbd> compare <span aria-hidden="true">·</span> <kbd>O</kbd> wide source <span aria-hidden="true">·</span> <kbd>Ctrl K</kbd> search
          </p>

          {(parts.length > 0 || ticks.length > 0) && (
            <div className="actionbar" role="region" aria-label="Actions">
              <div className="ab-left">
                {ticks.length ? (
                  <>
                    <span className="ab-k">Comparing</span>
                    {ticks.map((id) => {
                      const p = byId.get(id);
                      return p ? (
                        <button key={id} className="ab-chip press" onClick={() => toggleTick(id)} aria-label={`Remove ${p.rec.repoFullName} from compare`}>
                          <span className="mono">{p.no}</span> {p.rec.repoFullName.split("/")[1]} <IconClose size={12} />
                        </button>
                      ) : null;
                    })}
                    {ticks.length < 2 && <span className="ab-k">Pick one more</span>}
                  </>
                ) : (
                  <span className="ab-k">{parts.length} projects · {view.recommendations.filter((r) => r.decision === "saved").length} saved</span>
                )}
              </div>
              <div className="ab-right">
                <button className="btn btn-quiet" onClick={() => window.dispatchEvent(new Event("manth:help"))}>How to read this</button>
                <button className="btn" disabled={ticks.length < 2} onClick={() => setComparing(true)}>Compare{ticks.length ? ` ${ticks.length}` : ""}</button>
                <a className="btn btn-primary press" href={`/api/runs/${run.id}/export?format=md`} download>Export brief</a>
              </div>
            </div>
          )}
        </main>

        <aside ref={sheetRef} className="pane sheet" aria-label="Spec sheet" data-open={sheetOpen && !!sel} tabIndex={-1}>
          {sel ? (
            <SpecSheet key={sel.rec.id} part={sel} keywords={sel.req.keywords} ticked={ticks.includes(sel.rec.id)} onTick={() => toggleTick(sel.rec.id)} onDecide={(d) => decide(sel.rec, d)} onClose={closeSheet} />
          ) : (
            <div className="sheet-empty">
              <h2>Spec sheet</h2>
              <p>{live ? "The first part opens here when discovery finishes." : "Select a part to see the source it was judged on, how it was found, and what to watch for."}</p>
              <p className="small muted">Tick two or three parts to compare them side by side.</p>
            </div>
          )}
        </aside>
      </div>

      {comparing && <CompareSheet parts={ticks.map((id) => byId.get(id)).filter((p): p is Part => !!p)} onClose={() => setComparing(false)} onOpen={(id) => { setComparing(false); open(id); }} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      <div className="flash" role="status" aria-live="polite">{flash}</div>
    </div>
  );
}

function PlainCard({ part }: { part: Part }) {
  const { rec, repo, req } = part;
  const pl = plainFor(rec, repo, req.capability);
  const lic = licenseWords(rec.license);
  const h = healthWords(repo);
  const use = USE_WORDS[rec.useMode];
  return (
    <div className="plain-card">
      <p className="plain-what">{pl.text}</p>
      <p className="plain-src small muted">{pl.source === "model" ? "Explained by AI from the code it read." : pl.source === "maintainer" ? "In the maintainer's own words." : "Summary by Manth."}</p>
      <dl className="plain-facts">
        <div><dt>For your idea</dt><dd>{req.capability}{rec.fitReason ? `. ${rec.fitReason}` : ""}</dd></div>
        <div><dt>Can you use it?</dt><dd>{lic.long}</dd></div>
        <div><dt>How alive is it?</dt><dd>{h.updated}. {h.reach}.</dd></div>
        <div><dt>Next step</dt><dd><strong>{use.short}.</strong> {use.long}</dd></div>
      </dl>
    </div>
  );
}

function SpecSheet({
  part,
  keywords,
  ticked,
  onTick,
  onDecide,
  onClose,
}: {
  part: Part;
  keywords: string[];
  ticked: boolean;
  onTick: () => void;
  onDecide: (d: Recommendation["decision"]) => void;
  onClose: () => void;
}) {
  const { rec, ev, repo, no } = part;
  return (
    <div className="sheet-body">
      <div className="sheet-top">
        <button className="btn btn-quiet sheet-back" onClick={onClose}><IconArrowLeft /> Back to parts</button>
      </div>
      <h2 className="sheet-title">
        <span className="title-no">{no}</span>
        <a href={safeHref(`https://github.com/${rec.repoFullName}`)} target="_blank" rel="noopener noreferrer">
          {rec.repoFullName}
          <IconExternal size={14} />
        </a>
      </h2>
      <PlainCard part={part} />
      <p className="sheet-claim"><span className="sheet-k">What the code shows</span>{rec.claim}</p>

      <div className="sheet-actions">
        <button className="btn" aria-pressed={rec.decision === "saved"} onClick={() => onDecide("saved")}>{rec.decision === "saved" ? "Saved" : "Save"}</button>
        <button className="btn" aria-pressed={rec.decision === "rejected"} onClick={() => onDecide("rejected")}>{rec.decision === "rejected" ? "Rejected" : "Reject"}</button>
        <label className="check small"><input type="checkbox" checked={ticked} onChange={onTick} /> Compare</label>
      </div>

      {rec.fit && (
        <div className="judgment">
          <h3>Why it fits <span className="muted">· model judgment, not verification</span></h3>
          <p><span className={`fit fit-${rec.fit}`}>{rec.fit === "strong" ? "Strong fit." : "Partial fit."}</span> {rec.fitReason}</p>
        </div>
      )}

      <dl className="spec-dl">
        <dt>Use</dt>
        <dd><span className="use-word">{rec.useMode}.</span> {USE_TEXT[rec.useMode]}</dd>
        <dt>License</dt>
        <dd>{rec.license ?? "None detected"}</dd>
        <dt>Language</dt>
        <dd>{repo?.language ?? "Unknown"}</dd>
        <dt>Last push</dt>
        <dd className="num">{fmtDate(repo?.pushedAt)} <span className="muted">({ago(repo?.pushedAt)})</span></dd>
        <dt>Stars</dt>
        <dd className="num">{repo ? repo.stars.toLocaleString("en-US") : "Unknown"}</dd>
        <dt>Verified</dt>
        <dd><PinMark filled={rec.verification === "source-verified"} /> {rec.verification === "source-verified" ? "Source read at a pinned commit" : "Documentation only"}</dd>
      </dl>

      {ev && <SourceViewer ev={ev} keywords={keywords} />}

      <section className="sheet-sec" aria-labelledby="lim-h">
        <h3 id="lim-h">Limits</h3>
        <ul className="limits">
          {[...(ev?.limitations ?? []), ...rec.caveats].map((l, i) => <li key={i}>{l}</li>)}
        </ul>
      </section>

      <section className="sheet-sec" aria-labelledby="path-h">
        <h3 id="path-h">How it was found</h3>
        <ol className="path">
          {rec.lineage.map((s, i) => (
            <li key={i}>
              <a href={safeHref(s.locator)} target="_blank" rel="noopener noreferrer">{s.label}</a>
              {s.edgeId && <span className="edge mono">{s.edgeId}</span>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
