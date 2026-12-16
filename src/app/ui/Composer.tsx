"use client";
// The idea composer: live preview of building blocks as you type, inline validation,
// a magnetic primary action that turns into the progress bar of the run it starts.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { extractRequirements } from "../../discovery/requirements.ts";
import { Magnetic } from "./motion.tsx";

const STARTERS = {
  Interface: ["A UI kit that keeps apps from looking AI-generated", "A command palette with fuzzy search for React", "A markdown editor with live preview"],
  Agents: ["Long-term memory for coding agents over MCP", "A sandboxed agent that reads a repo without running it", "Schedule agent jobs with a small dashboard"],
  Data: ["Hybrid search over PDFs for a research assistant", "Offline sync between SQLite on mobile and a server", "Diff two JSON documents for humans"],
  Infra: ["A Postgres job queue with retries for Node", "Per-user rate limiting with a sliding window", "Find secrets committed to a git repo"],
} as const;

export function Composer({ usable, semantic }: { usable: boolean; semantic: boolean }) {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [touched, setTouched] = useState(false);
  const [language, setLanguage] = useState("");
  const [permissive, setPermissive] = useState(false);
  const [showC, setShowC] = useState(false);
  const [phase, setPhase] = useState<"idle" | "starting" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<keyof typeof STARTERS>("Interface");
  const [debounced, setDebounced] = useState("");
  const key = useRef(crypto.randomUUID());
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(idea), 220);
    return () => window.clearTimeout(t);
  }, [idea]);
  const preview = useMemo(() => (debounced.trim().length >= 8 ? extractRequirements(debounced, 4) : []), [debounced]);
  // auto-grow
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 260) + "px";
  }, [idea]);

  const len = idea.trim().length;
  const invalid = touched && len > 0 && len < 8;

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setTouched(true);
    if (len < 8) {
      ta.current?.focus();
      return;
    }
    setPhase("starting");
    setError(null);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, constraints: { language: language || undefined, license: permissive ? "permissive" : "any", excludeArchived: true }, idempotencyKey: key.current }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not start.");
      router.push(`/runs/${body.id}`);
    } catch (err) {
      setPhase("error");
      setError((err as Error).message);
      key.current = crypto.randomUUID();
    }
  }

  return (
    <form className="cmp" onSubmit={submit} noValidate>
      <div className={`cmp-box${invalid ? " is-invalid" : ""}`}>
        <label htmlFor="idea" className="sr-only">Describe what you want to build</label>
        <textarea
          id="idea"
          ref={ta}
          rows={2}
          value={idea}
          maxLength={1200}
          placeholder="Describe what you want to build, in your own words."
          onChange={(e) => setIdea(e.target.value)}
          onBlur={() => setTouched(true)}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && submit()}
          aria-invalid={invalid}
          aria-describedby="idea-hint"
        />
        <div className="cmp-bar">
          <button type="button" className="cmp-chip press" aria-expanded={showC} onClick={() => setShowC((x) => !x)}>
            Limits{language || permissive ? ` · ${[language, permissive ? "free to use" : ""].filter(Boolean).join(", ")}` : ""}
          </button>
          <span className="cmp-spacer" />
          <span className={`cmp-count num${len > 1100 ? " warn" : ""}`} aria-hidden="true">{len ? `${len}/1200` : ""}</span>
          <Magnetic>
            <button type="submit" className={`cmp-go btn-primary-lg ${phase === "starting" ? "is-progress" : ""}`} disabled={!usable || phase === "starting"}>
              <span className="cmp-go-label">{phase === "starting" ? "Starting discovery" : "Find building blocks"}</span>
              <span className="cmp-go-bar" aria-hidden="true" />
            </button>
          </Magnetic>
        </div>
      </div>
      <p id="idea-hint" className={`cmp-hint${invalid ? " is-error" : ""}`} aria-live="polite">
        {invalid ? `A little more, please: ${8 - len} more character${8 - len === 1 ? "" : "s"} so Manth can understand the idea.` : error ? error : len >= 8 ? "Press Ctrl Enter to search." : "Slang is fine. Manth works out what you mean."}
      </p>

      {showC && (
        <div className="cmp-limits">
          <label>
            <span>Language</span>
            <input value={language} maxLength={30} placeholder="Any" onChange={(e) => setLanguage(e.target.value)} />
          </label>
          <label className="cmp-toggle">
            <input type="checkbox" checked={permissive} onChange={(e) => setPermissive(e.target.checked)} />
            <span className="sq" aria-hidden="true" />
            Only projects that are free to use commercially
          </label>
        </div>
      )}

      <div className="cmp-preview" aria-live="polite">
        {preview.length > 0 ? (
          <>
            <span className="cmp-preview-k">{semantic ? "First guess, refined by AI when you search" : "Manth will look for"}</span>
            <ul>
              {preview.map((r, i) => (
                <li key={r.capability} style={{ ["--i" as string]: i }}>
                  <span className="pv-letter">{String.fromCharCode(65 + i)}</span>
                  {r.capability}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <div className="cmp-tabs" role="tablist" aria-label="Starting ideas">
              {(Object.keys(STARTERS) as (keyof typeof STARTERS)[]).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className="cmp-tab" onClick={() => setTab(k)}>{k}</button>
              ))}
            </div>
            <ul className="cmp-starters" role="tabpanel" key={tab}>
              {STARTERS[tab].map((s, i) => (
                <li key={s} style={{ ["--i" as string]: i }}>
                  <button type="button" className="press" onClick={() => { setIdea(s); ta.current?.focus(); }}>{s}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </form>
  );
}
