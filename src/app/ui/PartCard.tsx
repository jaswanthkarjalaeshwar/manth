"use client";
// Project card for the Plain view: real preview image and owner, plain words, live health, one save action.
import type { Part } from "./Workspace.tsx";
import { LiquidSave, useVelocityTilt } from "./motion.tsx";
import { USE_WORDS, healthWords, licenseWords, plainFor } from "./plain.ts";

export function PartCard({
  p,
  i,
  selected,
  ticked,
  onOpen,
  onTick,
  onSave,
}: {
  p: Part;
  i: number;
  selected: boolean;
  ticked: boolean;
  onOpen: () => void;
  onTick: () => void;
  onSave: () => void;
}) {
  const ref = useVelocityTilt<HTMLElement>();
  const pl = plainFor(p.rec, p.repo, p.req.capability);
  const lic = licenseWords(p.rec.license);
  const h = healthWords(p.repo);
  const owner = p.rec.repoFullName.split("/")[0]!;
  return (
    <article
      ref={ref}
      className={`wc${selected ? " is-sel" : ""}${p.rec.decision === "rejected" ? " is-rej" : ""}`}
      style={{ ["--i" as string]: i }}
      onClick={(e) => !(e.target as HTMLElement).closest("button,input,a") && onOpen()}
    >
      <div className="wc-img">
        <img src={`/api/img?repo=${encodeURIComponent(p.rec.repoFullName)}`} alt="" loading="lazy" />
        <span className="wc-no">{p.no}</span>
      </div>
      <div className="wc-body">
        <div className="wc-who">
          <img src={`/api/img?avatar=${encodeURIComponent(owner)}`} alt="" width={22} height={22} loading="lazy" />
          <button id={`part-${p.rec.id}`} className="wc-name" onClick={onOpen} aria-pressed={selected}>{p.rec.repoFullName}</button>
        </div>
        <p className="wc-plain">{pl.text}</p>
        <div className="wc-facts">
          {p.rec.fit && <span className={`wc-fit ${p.rec.fit}`}>{p.rec.fit === "strong" ? "Strong fit" : "Partial fit"}</span>}
          <span title={lic.long}>{lic.short}</span>
          <span className={h.stale ? "wc-stale" : ""}>{h.updated}</span>
          <span>{h.reach}</span>
        </div>
        {p.rec.discoveredVia === "graph" && <span className="wc-gem">Hidden gem · found through a contributor</span>}
        {p.rec.discoveredVia === "trend" && <span className="wc-gem">Rising · trending on Trendshift</span>}
        <div className="wc-actions">
          <span className="wc-next">{USE_WORDS[p.rec.useMode].short}</span>
          <label className={`wc-compare${ticked ? " is-on" : ""}`} title="Add to compare">
            <input type="checkbox" checked={ticked} onChange={onTick} aria-label={`Compare ${p.rec.repoFullName}`} />
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="11" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" /><rect x="9" y="2.5" width="4.5" height="11" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
            <span className="wc-compare-label">{ticked ? "Comparing" : "Compare"}</span>
          </label>
          <LiquidSave saved={p.rec.decision === "saved"} onToggle={onSave} label={p.rec.repoFullName} />
        </div>
      </div>
    </article>
  );
}
