// Plain-language translations for non-technical readers. Every sentence is derived from real stored facts
// (repository metadata, license, use mode, model judgment when one exists); nothing is invented.
import type { Recommendation, Repository } from "../../core/contracts.ts";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const strip = (s: string) => s.replace(/:[a-z0-9_+-]+:/gi, "").replace(/\s+/g, " ").trim();

/** What the project is, in plain words. Prefers the model's plain explanation, then the maintainer's own description. */
export function plainFor(rec: Recommendation, repo: Repository | undefined, capability: string): { text: string; source: "model" | "maintainer" | "manth" } {
  if (rec.plain) return { text: rec.plain, source: "model" };
  const d = repo?.description ? strip(repo.description) : "";
  if (d.length > 12) return { text: d.endsWith(".") ? d : d + ".", source: "maintainer" };
  return { text: `An open-source project with code for ${capability.toLowerCase()}.`, source: "manth" };
}

export function licenseWords(license: string | null): { short: string; long: string } {
  if (!license) return { short: "Look, don't copy", long: "No license file, so legally you can read it but not reuse it." };
  if (/^(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|0BSD|Unlicense|Zlib)$/.test(license))
    return { short: "Free to use", long: `${license}: you can use it in your own product, including commercially.` };
  if (/^(A?GPL|LGPL)/i.test(license)) return { short: "Free, with strings", long: `${license}: free, but using it may require your product to be open source too.` };
  return { short: "Check the terms", long: `${license}: read the license before using it.` };
}

export function healthWords(repo: Repository | undefined): { updated: string; reach: string; stale: boolean } {
  if (!repo) return { updated: "Unknown", reach: "Unknown", stale: false };
  const days = repo.pushedAt ? (Date.now() - Date.parse(repo.pushedAt)) / 864e5 : Infinity;
  const updated =
    days < 1 ? "Updated today" : days < 31 ? `Updated ${plural(Math.round(days), "day")} ago` : days < 365 ? `Updated ${plural(Math.round(days / 30.4), "month")} ago` : Number.isFinite(days) ? `Untouched for ${(days / 365).toFixed(days < 730 ? 1 : 0)} years` : "Last update unknown";
  const s = repo.stars;
  const reach = s >= 1000 ? `Widely used · ${s >= 10000 ? Math.round(s / 1000) + "k" : (s / 1000).toFixed(1) + "k"} stars` : s >= 50 ? `Has a following · ${s} stars` : `Little-known · ${s} stars`;
  return { updated, reach, stale: days > 730 };
}

export const USE_WORDS: Record<Recommendation["useMode"], { short: string; long: string }> = {
  install: { short: "Plug it in", long: "Ready to add to your product as a dependency." },
  adapt: { short: "Use parts of it", long: "Take the relevant piece and fit it to your product." },
  study: { short: "Learn from it", long: "Read how it works; don't copy the code." },
  build: { short: "Build it yourself", long: "Nothing reusable found." },
};

export type Verdict = { label: string; tone: "ready" | "adapt" | "study" | "build"; detail: string };

/** The answer per building block a product manager needs: can we reuse something, or do we build? */
export function verdictFor(recs: Recommendation[], done: boolean): Verdict {
  if (!recs.length)
    return done ? { label: "Build it yourself", tone: "build", detail: "No verified project covers this yet." } : { label: "Looking…", tone: "study", detail: "Discovery is still running." };
  const usable = recs.filter((r) => r.decision !== "rejected");
  const install = usable.find((r) => r.useMode === "install" && r.fit !== "partial");
  if (install) return { label: "Ready-made option", tone: "ready", detail: `${install.repoFullName} can be plugged in.` };
  const adapt = usable.find((r) => r.useMode === "adapt" || r.useMode === "install");
  if (adapt) return { label: "Starting point to adapt", tone: "adapt", detail: `${adapt.repoFullName} gets you part of the way.` };
  return { label: "Reference only", tone: "study", detail: "Useful to learn from; plan to build your own." };
}
