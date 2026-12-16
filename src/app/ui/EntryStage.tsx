"use client";
import { useEffect, useState } from "react";
import { IconClose, IconCopy } from "./icons.tsx";

const SECTIONS = [
  { id: "idea", label: "Idea" },
  { id: "replay", label: "Replay" },
  { id: "recent", label: "Recent" },
] as const;

/** One-time staggered reveal and the HUD's scroll-tracking index (the active item follows the section in view). */
export function EntryStage({ mode, partsTotal }: { mode: string; partsTotal: number }) {
  const [active, setActive] = useState<string>("idea");
  const [agents, setAgents] = useState(false);

  useEffect(() => {
    const go = () => requestAnimationFrame(() => document.body.classList.add("ready"));
    const t = window.setTimeout(go, 1200);
    document.fonts?.ready.then(() => {
      window.clearTimeout(t);
      go();
    });
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (vis) setActive(vis.target.id);
      },
      { threshold: [0.25, 0.5, 0.75] },
    );
    els.forEach((e) => io.observe(e));
    const openAgents = () => setAgents(true);
    window.addEventListener("manth:agents", openAgents);
    // Gentle pointer parallax on the giant words (skipped under reduced motion or coarse pointers).
    const still = window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse)").matches;
    const onMove = (e: PointerEvent) => {
      const x = (e.clientX / window.innerWidth - 0.5) * 2;
      const y = (e.clientY / window.innerHeight - 0.5) * 2;
      document.documentElement.style.setProperty("--px", x.toFixed(3));
      document.documentElement.style.setProperty("--py", y.toFixed(3));
    };
    if (!still) window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("manth:agents", openAgents);
      io.disconnect();
      window.clearTimeout(t);
      document.body.classList.remove("ready");
    };
  }, []);

  return (
    <>
      <nav className="hud-menu rv" style={{ ["--d" as string]: "0.30s" }} aria-label="Sections">
        <ol>
          {SECTIONS.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} aria-current={active === s.id ? "true" : undefined}>
                <span className="hud-n">{String(i + 1).padStart(3, "0")}</span> {s.label}
              </a>
            </li>
          ))}
          <li>
            <a href="/ops"><span className="hud-n">004</span> Operations</a>
          </li>
        </ol>
      </nav>

      <div className="hud-rail hud-rail-left rv" aria-hidden="true" style={{ ["--d" as string]: "0.50s" }}>
        <span>001</span>
        <i />
        <b data-on={active === "idea"} />
        <b data-on={active === "replay"} />
        <b data-on={active === "recent"} />
        <i />
        <span>003</span>
      </div>

      <div className="hud-rail hud-rail-right rv" style={{ ["--d" as string]: "0.50s" }}>
        <i aria-hidden="true" />
        <span className="hud-mode">{mode}</span>
        <i aria-hidden="true" />
      </div>

      <a className="hud-scroll rv" href="#replay" style={{ ["--d" as string]: "0.70s" }}>
        <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M7 1v13M2 9l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
        <span>See a run</span>
      </a>

      <button className="hud-agents rv" style={{ ["--d" as string]: "0.60s" }} onClick={() => setAgents(true)} aria-haspopup="dialog">
        <span className="hud-agents-strip">
          <svg width="9" height="10" viewBox="0 0 9 10" aria-hidden="true"><path d="M0 0l9 5-9 5z" fill="currentColor" /></svg>
          <span>Connect</span>
        </span>
        <span className="hud-agents-body">
          <span className="hud-agents-title">Agents</span>
          <span className="hud-agents-sub">Use Manth from Claude Code or any MCP client. {partsTotal} parts in the recorded run are one call away.</span>
        </span>
      </button>

      {agents && <AgentsDialog onClose={() => setAgents(false)} />}
    </>
  );
}

export function AgentsDialog({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const cmd = "claude mcp add manth -- node --experimental-strip-types /path/to/manth/scripts/mcp.ts";
  return (
    <dialog
      className="agents-dialog"
      ref={(d) => {
        if (d && !d.open) d.showModal();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby="agents-h"
    >
      <header>
        <h2 id="agents-h">Connect an agent</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close"><IconClose /></button>
      </header>
      <p>Manth runs a local MCP server. Agents get the same parts, pinned evidence and lineage you see here. It holds no keys and only talks to this machine.</p>
      <div className="agents-cmd">
        <code>{cmd}</code>
        <button
          className="btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(cmd);
              setCopied(true);
            } catch {
              /* clipboard unavailable */
            }
          }}
        >
          <IconCopy /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <ul className="agents-tools">
        <li><code>discover_components</code> start a discovery from an idea</li>
        <li><code>get_discovery_results</code> ranked parts with pinned evidence</li>
        <li><code>compare_components</code> two or three parts side by side</li>
        <li><code>export_project_brief</code> a brief another agent can act on</li>
      </ul>
      <p className="small muted">Full reference: docs/AGENT-API.md. Keep Manth running while the agent uses it.</p>
    </dialog>
  );
}
