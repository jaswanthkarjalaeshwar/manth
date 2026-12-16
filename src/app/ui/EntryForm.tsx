"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

const STARTERS = {
  Agents: ["Long-term memory for coding agents over MCP", "A sandboxed agent that reads a repo without running it", "Schedule agent jobs with a small dashboard"],
  Interface: ["Design guidance that keeps UI from looking AI-generated", "A command palette with fuzzy search for React", "A markdown editor with live preview"],
  Data: ["Hybrid search over PDFs with BM25 and embeddings", "Offline sync between SQLite on mobile and a server", "Diff two JSON documents for humans"],
  Infra: ["A Postgres job queue with retries for Node", "Per-user rate limiting with a sliding window", "Find secrets committed to a git repo"],
} as const;

export function EntryForm({ example, usable }: { example: string | null; usable: boolean }) {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [language, setLanguage] = useState("");
  const [license, setLicense] = useState<"any" | "permissive">("any");
  const [excludeArchived, setExcludeArchived] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showC, setShowC] = useState(false);
  const [tab, setTab] = useState<keyof typeof STARTERS>("Agents");
  const summary = [language.trim(), license === "permissive" ? "permissive" : "", excludeArchived ? "" : "archived ok"].filter(Boolean).join(", ");
  const key = useRef(crypto.randomUUID());
  const ref = useRef<HTMLTextAreaElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (idea.trim().length < 8) {
      setError("Describe the idea in a sentence or two.");
      ref.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, constraints: { language: language || undefined, license, excludeArchived }, idempotencyKey: key.current }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not start discovery.");
      router.push(`/runs/${body.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      key.current = crypto.randomUUID();
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="compose">
        <label htmlFor="idea" className="sr-only">Your idea</label>
        <textarea
          id="idea"
          ref={ref}
          className="textarea"
          value={idea}
          maxLength={1200}
          placeholder="A local-first memory layer for coding agents, stored in SQLite and served over MCP"
          onChange={(e) => setIdea(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
          }}
          aria-invalid={!!error}
          aria-describedby={error ? "idea-error" : "idea-help"}
        />
        <div className="compose-bar">
          <button type="button" className="btn btn-quiet" aria-expanded={showC} aria-controls="constraints" onClick={() => setShowC((x) => !x)}>
            Constraints{summary ? <span className="muted">· {summary}</span> : null}
          </button>
          {example && (
            <button type="button" className="btn btn-quiet" onClick={() => { setIdea(example); ref.current?.focus(); }}>
              Use the recorded example
            </button>
          )}
          <span className="spacer" />
          <span id="idea-help" className="small muted hide-sm"><kbd>Ctrl</kbd> <kbd>Enter</kbd></span>
          <button className="btn btn-primary" type="submit" disabled={busy || !usable}>{busy ? "Starting…" : "Find building blocks"}</button>
        </div>
      </div>

      {showC && (
        <div id="constraints" className="constraints-grid">
          <div className="field">
            <label htmlFor="lang">Language</label>
            <input id="lang" className="input" value={language} maxLength={30} placeholder="Any" onChange={(e) => setLanguage(e.target.value)} />
          </div>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">License</legend>
            <div className="radio-row">
              <label className="check"><input type="radio" name="license" checked={license === "any"} onChange={() => setLicense("any")} /> Any</label>
              <label className="check"><input type="radio" name="license" checked={license === "permissive"} onChange={() => setLicense("permissive")} /> Permissive only</label>
            </div>
          </fieldset>
          <label className="check small" style={{ height: 34 }}><input type="checkbox" checked={excludeArchived} onChange={(e) => setExcludeArchived(e.target.checked)} /> Exclude archived</label>
        </div>
      )}

      {error && <p id="idea-error" className="form-error" role="alert">{error}</p>}

      <div className="starters">
        <div className="starter-tabs" role="tablist" aria-label="Starting ideas">
          {Object.keys(STARTERS).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className="starter-tab" onClick={() => setTab(k as keyof typeof STARTERS)}>
              {k}
            </button>
          ))}
        </div>
        <ul className="starter-list" role="tabpanel" key={tab}>
          {STARTERS[tab].map((s) => (
            <li key={s}>
              <button type="button" onClick={() => { setIdea(s); ref.current?.focus(); }}>
                <span aria-hidden="true">↳</span> {s}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </form>
  );
}
