"use client";
import { useEffect, useRef, useState } from "react";
import { PinMark } from "./icons.tsx";

export type Demo = {
  recordedAt: string;
  idea: string;
  requests: number;
  sections: { letter: string; capability: string }[];
  events: { kind: string; summary: string }[];
  parts: { no: string; repo: string; claim: string; license: string | null; use: string; via: "search" | "graph" }[];
};

const EVENT_MS = 170;
const PART_MS = 140;
const HOLD_MS = 6000;

/**
 * Replays a real recorded discovery run: its actual events in order, then its actual parts.
 * Nothing here is generated; it is the stored record played back at a readable pace.
 */
export function RunReplay({ demo }: { demo: Demo }) {
  const [step, setStep] = useState(0); // 0..events.length, then parts, then hold
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const total = demo.events.length + demo.parts.length;
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      setStill(mq.matches);
      if (mq.matches) setStep(total);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [total]);

  useEffect(() => {
    if (paused || still) return;
    const delay = step < demo.events.length ? EVENT_MS : step < total ? PART_MS : HOLD_MS;
    timer.current = window.setTimeout(() => setStep((s) => (s >= total ? 0 : s + 1)), delay);
    return () => window.clearTimeout(timer.current);
  }, [step, paused, still, demo.events.length, total]);

  const shown = demo.events.slice(0, Math.min(step, demo.events.length));
  const partsShown = Math.max(0, step - demo.events.length);
  const count = (k: string) => shown.filter((e) => e.kind === k).length;
  const done = step >= demo.events.length;
  const last = shown.at(-1);

  return (
    <figure
      className="replay"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      aria-label="Replay of a recorded discovery run"
    >
      <div className="replay-tag" aria-hidden="true">
        <span className="replay-tag-n num">{String(Math.min(partsShown, demo.parts.length)).padStart(2, "0")}</span>
        <span className="replay-tag-l">parts</span>
      </div>
      <div className="replay-bar">
        <span className="replay-dot" data-done={done} aria-hidden="true" />
        <span className="replay-status" key={done ? "done" : last?.summary ?? "start"} aria-hidden="true">
          {done ? `Complete · ${demo.parts.length} parts` : last?.summary ?? "Starting"}
        </span>
        <span className="replay-facts num muted">
          {count("search")} searches · {count("edge_followed")} relationships · {count("source_read")} files read
        </span>
      </div>

      <div className="replay-body">
        <p className="replay-idea">{demo.idea}</p>
        {demo.sections.map((s) => {
          const parts = demo.parts.filter((p) => p.no.startsWith(s.letter + "-"));
          return (
            <div className="replay-sec" key={s.letter}>
              <div className="replay-sec-head">
                <span className="sec-letter-sm">{s.letter}</span>
                <span>{s.capability}</span>
              </div>
              <ul>
                {parts.map((p) => {
                  const idx = demo.parts.indexOf(p);
                  const visible = idx < partsShown;
                  return (
                    <li key={p.no} className={visible ? "in" : ""} aria-hidden={!visible}>
                      <span className="mono muted">{p.no}</span>
                      <span className="mono replay-repo">{p.repo}</span>
                      <span className="replay-meta muted">
                        <PinMark filled /> {p.license ?? "No license"} · {p.use}
                        {p.via === "graph" && <span className="replay-via"> · via contributor</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      <figcaption className="replay-cap small muted">
        Replay of a real run recorded {new Date(demo.recordedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} against public GitHub, {demo.requests} requests.{" "}
        {still ? "" : paused ? "Paused." : "Hover to pause."}
      </figcaption>
    </figure>
  );
}
