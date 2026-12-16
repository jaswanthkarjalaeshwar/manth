"use client";
import { useEffect, useState } from "react";
import { IconClose, PinMark } from "./icons.tsx";

/** "?" button plus the help panel. Also opens on the ? key anywhere outside text fields. */
export function HelpButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "?" && !["INPUT", "TEXTAREA"].includes(t.tagName) && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("manth:help", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("manth:help", onOpen);
    };
  }, []);
  return (
    <>
      <button type="button" className={`help-btn ${className}`} onClick={() => setOpen(true)} aria-label="What is Manth and how do I use it?" title="Help (?)">
        ?
      </button>
      {open && <HelpDialog onClose={() => setOpen(false)} />}
    </>
  );
}

const TABS = ["What it is", "How to use it", "Why not just ask ChatGPT?", "Words on screen"] as const;

function HelpDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("What it is");
  return (
    <dialog
      className="help-dialog"
      ref={(d) => {
        if (d && !d.open) d.showModal();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby="help-h"
    >
      <header className="help-head">
        <h2 id="help-h">Manth, in short</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close help"><IconClose /></button>
      </header>
      <div className="help-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className="help-tab" onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      <div className="help-body" role="tabpanel" key={tab}>
        {tab === "What it is" && (
          <>
            <p className="help-lead">You describe something you want to build. Manth finds real open-source projects on GitHub that already do parts of it, explains each one in plain words, and tells you whether you can use it, adapt it, learn from it, or should build that part yourself.</p>
            <p>It is for anyone shaping a product: founders, product managers, designers and engineers. You do not need to read code to use it; the code is there when you want proof.</p>
            <ul className="help-list">
              <li><strong>Input:</strong> an idea in a sentence or two, plus optional limits (a language, free-to-use licenses only).</li>
              <li><strong>Output:</strong> your idea split into building blocks, the best existing projects for each, and a verdict per block.</li>
              <li><strong>Hand-off:</strong> a brief in Markdown or JSON for your team or a coding agent.</li>
            </ul>
          </>
        )}
        {tab === "How to use it" && (
          <ol className="help-steps">
            <li><span>1</span><div><strong>Describe the idea.</strong> Write it the way you would to a colleague. Slang is fine; Manth works out what you mean. Or pick a starter idea under the box.</div></li>
            <li><span>2</span><div><strong>Read the summary first.</strong> It lists the building blocks your idea needs and, for each, whether a ready-made option exists.</div></li>
            <li><span>3</span><div><strong>Open a project to check it.</strong> The side panel explains it in plain words, shows whether you may use it, how alive it is, and the exact code it was judged on. Use Plain or Technical view, whichever suits you.</div></li>
            <li><span>4</span><div><strong>Decide and share.</strong> Save or reject projects, compare two or three side by side, then export a brief or connect a coding agent.</div></li>
          </ol>
        )}
        {tab === "Why not just ask ChatGPT?" && (
          <>
            <p className="help-lead">A chat assistant is good for brainstorming. Manth is for deciding, and every answer can be checked.</p>
            <table className="help-compare">
              <thead><tr><th /><th>Typical chat answer</th><th>Manth</th></tr></thead>
              <tbody>
                <tr><th>Do the projects exist?</th><td>Usually, but names, links and features can be made up or out of date.</td><td>Every project was fetched from GitHub during your search. Nothing is listed that was not found.</td></tr>
                <tr><th>Is it alive and usable?</th><td>Often from training data months old.</td><td>Last update, popularity and license read live, in plain words.</td></tr>
                <tr><th>Proof it does the job</th><td>A description.</td><td>The exact file and lines it was judged on, pinned to a fixed version you can open.</td></tr>
                <tr><th>Hidden gems</th><td>Tends to repeat the famous projects.</td><td>Follows the people behind good projects to their lesser-known work.</td></tr>
                <tr><th>A decision</th><td>A list to research yourself.</td><td>Per building block: plug in, adapt, learn from, or build.</td></tr>
                <tr><th>Hand-off</th><td>Copy and paste.</td><td>A structured brief, and a direct connection for coding agents.</td></tr>
              </tbody>
            </table>
            <p className="small muted">Honest limits: Manth reads code but never runs it, judgments of fit can be wrong (they are labelled as judgments), and it only searches public GitHub.</p>
          </>
        )}
        {tab === "Words on screen" && (
          <dl className="help-glossary">
            <dt>Building block</dt><dd>One capability your idea needs, such as "user login" or "search over documents".</dd>
            <dt>Plug it in</dt><dd>Free license, maintained and packaged: add it to your product.</dd>
            <dt>Use parts of it</dt><dd>Free license: lift the relevant piece rather than the whole project.</dd>
            <dt>Learn from it</dt><dd>No license or restrictive terms: read it for the approach, don't copy.</dd>
            <dt>Strong fit / Partial fit</dt><dd>An AI judgment of how well the project serves your intent, made after reading its code. A judgment, not a guarantee.</dd>
            <dt><PinMark filled /> Read at a pinned commit</dt><dd>Manth opened this exact file at a fixed version; the link always shows the same code.</dd>
            <dt>Found through a contributor</dt><dd>Not from search: someone who builds a related project also built this one.</dd>
            <dt>Live / Fixture</dt><dd>Live searches GitHub now. Fixture replays a recorded search for demos and tests.</dd>
            <dt>Part number (A-1)</dt><dd>Building block letter and rank, so people can refer to "B-2" in a meeting.</dd>
          </dl>
        )}
      </div>
      <footer className="help-foot small muted">Press <kbd>?</kbd> anytime to open this. <kbd>Ctrl K</kbd> searches parts and actions.</footer>
    </dialog>
  );
}
