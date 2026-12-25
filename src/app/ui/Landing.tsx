"use client";
// Manth landing: one idea per screen, told with a real recorded run.
import { useEffect, useState } from "react";
import { Composer } from "./Composer.tsx";
import { AgentsDialog } from "./EntryStage.tsx";
import { DemoPicker, SOURCE, type DemoList } from "./DemoPicker.tsx";
import { HelpButton } from "./Help.tsx";
import { Magnetic, PressRipple, useInView, useVelocityTilt } from "./motion.tsx";

export type Showcase = {
  runId: string;
  recordedAt: string;
  idea: string;
  usage: { githubRequests: number; modelCalls: number };
  capabilities: { letter: string; capability: string; intent: string | null; parts: number }[];
  parts: {
    no: string; capability: string; repo: string; owner: string; plain: string; fit: "strong" | "partial" | null; fitReason: string | null;
    license: string | null; useMode: "install" | "adapt" | "study" | "build"; via: "search" | "graph"; lineage: string[]; stars: number; pushedAt: string | null;
    evidence: { path: string; sha: string; url: string; lineStart: number | null; excerpt: string } | null;
  }[];
};

const USE = { install: "Plug it in", adapt: "Use parts of it", study: "Learn from it", build: "Build it" } as const;
const ago = (iso: string | null) => {
  if (!iso) return "unknown";
  const d = (Date.now() - Date.parse(iso)) / 864e5;
  return d < 1 ? "today" : d < 31 ? `${Math.round(d)} day${Math.round(d) === 1 ? "" : "s"} ago` : d < 365 ? `${Math.round(d / 30.4)} month${Math.round(d / 30.4) === 1 ? "" : "s"} ago` : `${(d / 365).toFixed(1)} years ago`;
};
const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

export type Rising = { repo: string; description: string | null; language: string | null; stars: number; created: string | null; topic: string };

export function Landing({ showcase, usable, semantic, modeLine, recent, rising = [], demo }: { demo?: DemoList; showcase: Showcase | null; usable: boolean; semantic: boolean; modeLine: string; recent: { id: string; idea: string; status: string; createdAt: string }[]; rising?: Rising[] }) {
  const [scrolled, setScrolled] = useState(false);
  const [agents, setAgents] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    const open = () => setAgents(true);
    window.addEventListener("manth:agents", open);
    requestAnimationFrame(() => document.body.classList.add("ready"));
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("manth:agents", open);
    };
  }, []);

  return (
    <div className="lp">
      <PressRipple />
      <header className={`lp-nav${scrolled ? " is-scrolled" : ""}`}>
        <a className="lp-logo" href="/" aria-label="Manth home"><span className="lp-mark" aria-hidden="true">m</span>manth</a>
        <nav aria-label="Sections">
          <a href="#how">How it works</a>
          <a href="#projects">Results</a>
          <a href="#different">Why Manth</a>
          <button type="button" onClick={() => setAgents(true)}>For agents</button>
          {demo ? <a href={SOURCE}>Code</a> : <a href="/ops">Operations</a>}
        </nav>
        <div className="lp-nav-end">
          <HelpButton />
          <a className="btn btn-primary lp-nav-cta" href="#start">Start</a>
        </div>
      </header>

      <section className="hx" id="start" aria-labelledby="hero-h">
        <div className="hx-copy">
          <h1 id="hero-h" className="hx-title">The open source<br />your idea is<br />made of.</h1>
          <p className="hx-sub">{demo ? "You describe an idea. Manth reads what you mean, searches all of GitHub, opens the actual code, and tells you in plain words what to reuse and what to build." : "Describe what you want to build. Manth reads what you mean, searches all of GitHub and what is trending right now, opens the actual code, and tells you in plain words what to reuse and what to build."}</p>
          <p className="hx-facts"><span>All of GitHub</span><span>Trending on Trendshift</span><span>Code read, never run</span></p>
        </div>
        <div className="hx-panel">
          {demo ? <DemoPicker demo={demo} /> : <Composer usable={usable} semantic={semantic} />}
          {rising.length > 0 && (
            <div className="hx-rising">
              <div className="hx-rising-head"><span>Rising this week</span><a href="https://trendshift.io" target="_blank" rel="noopener noreferrer">via Trendshift</a></div>
              <ul>
                {rising.map((r, i) => (
                  <li key={r.repo} style={{ ["--i" as string]: i }}>
                    <img src={`/api/img?avatar=${encodeURIComponent(r.repo.split("/")[0]!)}`} alt="" width={26} height={26} loading="lazy" />
                    <span className="hx-r-main">
                      <a href={`https://github.com/${r.repo}`} target="_blank" rel="noopener noreferrer">{r.repo}</a>
                      <span>{r.description ?? ""}</span>
                    </span>
                    <span className="hx-r-meta num">{k(r.stars)}<small>{r.topic.replace(/-/g, " ")}</small></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!demo && <p className="hx-mode">{modeLine}</p>}
        </div>
        {recent.length > 0 && (
          <div className="hx-recent">
            <span>Your recent searches</span>
            {recent.filter((r, i, a) => a.findIndex((x) => x.idea === r.idea) === i).slice(0, 3).map((r) => (
              <a key={r.id} href={`/runs/${r.id}`} title={r.idea}>{r.idea.length > 52 ? r.idea.slice(0, 51) + "…" : r.idea}</a>
            ))}
          </div>
        )}
      </section>

      {showcase && <Exploded s={showcase} />}
      {showcase && <Projects s={showcase} recorded={!!demo} />}
      {showcase && <CodeProof s={showcase} />}
      {showcase && <Gems s={showcase} />}
      {showcase && <Decision s={showcase} />}
      <Different />

      <section className="lp-final">
        <h2 className="lp-display-s">{demo ? "See what it finds." : "What are you building?"}</h2>
        <Magnetic><a className="btn-primary-lg press" href="#start" onClick={() => setTimeout(() => document.getElementById("idea")?.focus(), 400)}>{demo ? "Pick a search" : "Describe your idea"}</a></Magnetic>
      </section>
      <footer className="lp-foot">
        <span>manth · {demo ? "recorded searches" : "runs on your machine"} · reads public GitHub only · never runs code it finds</span>
        <span>{demo ? <a href={SOURCE}>Code</a> : <a href="/ops">Operations</a>} · <button type="button" onClick={() => window.dispatchEvent(new Event("manth:help"))}>Help</button></span>
      </footer>
      {agents && <AgentsDialog onClose={() => setAgents(false)} />}
    </div>
  );
}

function Exploded({ s }: { s: Showcase }) {
  const [ref, inView] = useInView<HTMLDivElement>(0.35);
  return (
    <section className="lp-sec" id="how" aria-labelledby="how-h">
      <h2 id="how-h" className="lp-display-s">Say it your way.<br />Manth hears what you mean.</h2>
      <p className="lp-sub">Someone typed this. Keyword search took “non” literally and returned an Android patcher. Manth read the intent and split it into the building blocks it needs.</p>
      <div ref={ref} className={`xv${inView ? " in" : ""}`}>
        <div className="xv-core">
          <span className="xv-quote">“{s.idea}”</span>
        </div>
        {s.capabilities.map((c, i) => (
          <article key={c.letter} className="xv-part" style={{ ["--i" as string]: i }}>
            <span className="xv-letter">{c.letter}</span>
            <h3>{c.capability}</h3>
            <p>{c.intent}</p>
            <span className="xv-count">{c.parts} projects found</span>
          </article>
        ))}
      </div>
    </section>
  );
}

function ProjectCard({ p, i }: { p: Showcase["parts"][number]; i: number }) {
  const ref = useVelocityTilt<HTMLElement>();
  return (
    <article ref={ref} className="pc" style={{ ["--i" as string]: i }}>
      <div className="pc-img"><img src={`/api/img?repo=${encodeURIComponent(p.repo)}`} alt="" loading="lazy" /></div>
      <div className="pc-body">
        <div className="pc-who">
          <img src={`/api/img?avatar=${encodeURIComponent(p.owner)}`} alt="" width={22} height={22} loading="lazy" />
          <span className="pc-repo">{p.repo}</span>
        </div>
        <p className="pc-plain">{p.plain}</p>
        <div className="pc-facts">
          <span className={`pc-fit ${p.fit ?? ""}`}>{p.fit === "strong" ? "Strong fit" : p.fit === "partial" ? "Partial fit" : ""}</span>
          <span>{p.license && /^(MIT|Apache-2\.0|BSD|ISC)/.test(p.license) ? "Free to use" : p.license ? p.license : "Look, don't copy"}</span>
          <span>Updated {ago(p.pushedAt)}</span>
          <span>{k(p.stars)} stars</span>
        </div>
        {p.via === "graph" && <span className="pc-gem">Hidden gem · found through a contributor</span>}
      </div>
    </article>
  );
}

function Projects({ s, recorded }: { s: Showcase; recorded: boolean }) {
  const pick = [...s.parts.filter((p) => p.via === "graph"), ...s.parts.filter((p) => p.fit === "strong" && p.via !== "graph")].slice(0, 6);
  const [ref, inView] = useInView<HTMLDivElement>(0.15);
  return (
    <section className="lp-night" id="projects" aria-labelledby="proj-h">
      <h2 id="proj-h" className="lp-display-s">{recorded ? "Real projects. Really checked." : "Real projects. Checked today."}</h2>
      <p className="lp-sub">Every project was fetched from GitHub during the search. Nothing is listed that was not found. {recorded ? "Popularity, license and last update are from 16 December 2026, the day this search ran." : "Popularity, license and last update are read live and said in plain words."}</p>
      <div ref={ref} className={`pc-grid${inView ? " in" : ""}`}>
        {pick.map((p, i) => <ProjectCard key={p.repo} p={p} i={i} />)}
      </div>
      <p className="lp-note">From one real run: {s.parts.length} projects across {s.capabilities.length} building blocks, {s.usage.githubRequests} GitHub requests, {s.usage.modelCalls} AI calls.</p>
    </section>
  );
}

function CodeProof({ s }: { s: Showcase }) {
  const p = s.parts.find((x) => x.fit === "strong" && x.evidence && x.evidence.excerpt.split("\n").length > 6) ?? s.parts.find((x) => x.evidence);
  const [ref, inView] = useInView<HTMLDivElement>(0.3);
  if (!p?.evidence) return null;
  const lines = p.evidence.excerpt.split("\n");
  return (
    <section className="lp-sec lp-split" aria-labelledby="code-h">
      <div>
        <h2 id="code-h" className="lp-display-s">See the code<br />that does it.</h2>
        <p className="lp-sub">A description is a claim. Manth opens the actual file, at a fixed version, and shows you the lines it judged. The link always shows the same code.</p>
        <p className="lp-small"><strong>{p.repo}</strong><br />{p.plain}</p>
      </div>
      <div ref={ref} className={`code-card${inView ? " in" : ""}`}>
        <div className="code-card-bar"><span className="mono">{p.evidence.path}</span><span className="mono muted">{p.evidence.sha.slice(0, 7)}</span></div>
        <pre>
          {lines.map((l, i) => (
            <span key={i} className="code-line" style={{ ["--i" as string]: i }}>
              <span className="code-ln">{(p.evidence!.lineStart ?? 1) + i}</span>
              {l || " "}
            </span>
          ))}
        </pre>
      </div>
    </section>
  );
}

function Gems({ s }: { s: Showcase }) {
  const g = s.parts.find((p) => p.via === "graph");
  const [ref, inView] = useInView<HTMLOListElement>(0.4);
  if (!g) return null;
  const person = g.lineage[1]?.split(" ")[0] ?? g.owner;
  const steps = [
    { title: "Search finds a strong project", detail: g.lineage[0]?.replace("Search reached ", "") ?? "", img: null as string | null },
    { title: `${person} built it`, detail: "Manth looks at who actually writes the code.", img: person },
    { title: `${person} also built this`, detail: g.repo, img: null },
    { title: "Manth reads the code", detail: g.lineage[3] ?? "", img: null },
  ];
  return (
    <section className="lp-sec" aria-labelledby="gems-h">
      <h2 id="gems-h" className="lp-display-s">The best projects aren't<br />always the famous ones.</h2>
      <p className="lp-sub">Search ranks by popularity. Manth also follows the people behind good projects to the lesser-known things they built.</p>
      <ol ref={ref} className={`gem-path${inView ? " in" : ""}`}>
        {steps.map((st, i) => (
          <li key={i} style={{ ["--i" as string]: i }}>
            <span className="gem-dot">{st.img ? <img src={`/api/img?avatar=${encodeURIComponent(st.img)}`} alt="" /> : i + 1}</span>
            <strong>{st.title}</strong>
            <span>{st.detail}</span>
          </li>
        ))}
      </ol>
      <p className="lp-small">{g.plain}</p>
    </section>
  );
}

function Decision({ s }: { s: Showcase }) {
  const rows = s.capabilities.map((c) => {
    const ps = s.parts.filter((p) => p.capability === c.capability);
    const best = ps.find((p) => p.useMode === "install" && p.fit === "strong") ?? ps.find((p) => p.useMode !== "study") ?? ps[0];
    const tone = !best ? "build" : best.useMode === "install" ? "ready" : best.useMode === "adapt" ? "adapt" : "study";
    const label = tone === "ready" ? "Ready-made option" : tone === "adapt" ? "Starting point to adapt" : tone === "study" ? "Reference only" : "Build it yourself";
    return { c, best, tone, label };
  });
  return (
    <section className="lp-sec" aria-labelledby="dec-h">
      <h2 id="dec-h" className="lp-display-s">A decision, not an essay.</h2>
      <p className="lp-sub">For each building block: plug something in, adapt it, learn from it, or build it. With the one project to start from.</p>
      <ul className="dec">
        {rows.map((r, i) => (
          <li key={r.c.letter} style={{ ["--i" as string]: i }}>
            <span className="dec-letter">{r.c.letter}</span>
            <span className="dec-cap">{r.c.capability}</span>
            <span className={`dec-verdict v-${r.tone}`}>{r.label}</span>
            <span className="dec-pick">{r.best ? <>{r.best.repo} · {USE[r.best.useMode]}</> : "Nothing reusable found"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Different() {
  const rows = [
    ["Do the projects exist?", "Names and links can be made up or out of date.", "Fetched from GitHub during your search."],
    ["Is it alive and usable?", "Often from data months old.", "Last update, popularity and license, read live."],
    ["Proof it does the job", "A description.", "The exact file and lines, at a fixed version."],
    ["What do I do next?", "A list to research yourself.", "Plug in, adapt, learn from, or build."],
  ];
  return (
    <section className="lp-sec" id="different" aria-labelledby="diff-h">
      <h2 id="diff-h" className="lp-display-s">Why not just ask a chatbot?</h2>
      <p className="lp-sub">Chat assistants are great for brainstorming. Manth is for deciding, and every answer can be checked.</p>
      <div className="diff">
        <div className="diff-head"><span /><span>Typical chat answer</span><span>Manth</span></div>
        {rows.map(([q, a, b]) => (
          <div className="diff-row" key={q}><span>{q}</span><span>{a}</span><span>{b}</span></div>
        ))}
      </div>
      <p className="lp-small">Honest limits: Manth reads code but never runs it, its fit judgments can be wrong (they are labelled), and it only searches public GitHub.</p>
    </section>
  );
}
