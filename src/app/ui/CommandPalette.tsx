"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconSearch } from "./icons.tsx";

export type Command = { id: string; group: "Actions" | "Sections" | "Parts"; label: string; detail?: string; hint?: string; run: () => void };

const score = (c: Command, q: string) => {
  if (!q) return 1;
  const hay = `${c.label} ${c.detail ?? ""} ${c.hint ?? ""}`.toLowerCase();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.every((w) => hay.includes(w))) return 0;
  return hay.startsWith(words[0]!) ? 3 : c.label.toLowerCase().includes(q.toLowerCase()) ? 2 : 1;
};

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.showModal();
    input.current?.focus();
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener("cancel", onCancel);
    return () => d.removeEventListener("cancel", onCancel);
  }, [onClose]);

  const results = useMemo(() => {
    const scored = commands.map((c) => ({ c, s: score(c, q.trim()) })).filter((x) => x.s > 0);
    const order = { Parts: 0, Actions: 1, Sections: 2 } as const;
    return scored.sort((a, b) => (q ? b.s - a.s : 0) || order[a.c.group] - order[b.c.group]).map((x) => x.c).slice(0, 14);
  }, [commands, q]);
  useEffect(() => setI(0), [q]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    setTimeout(c.run, 0);
  };

  let lastGroup = "";
  return (
    <dialog ref={ref} className="palette" aria-label="Search parts and actions" onClick={(e) => e.target === ref.current && onClose()}>
      <div className="palette-input">
        <IconSearch />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Jump to a part, section or action"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={results[i] ? `cmd-${results[i]!.id}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setI((x) => Math.min(results.length - 1, x + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setI((x) => Math.max(0, x - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(results[i]);
            }
          }}
        />
        <kbd>Esc</kbd>
      </div>
      <ul id="palette-list" role="listbox" className="palette-list">
        {results.map((c, n) => {
          const head = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <li key={c.id} role="presentation">
              {head && <div className="palette-group" role="presentation">{head}</div>}
              <div
                id={`cmd-${c.id}`}
                role="option"
                aria-selected={n === i}
                className="palette-item"
                onMouseMove={() => setI(n)}
                onClick={() => run(c)}
              >
                {c.hint && <span className="mono palette-hint">{c.hint}</span>}
                <span className="palette-label">{c.label}</span>
                {c.detail && <span className="palette-detail muted">{c.detail}</span>}
              </div>
            </li>
          );
        })}
        {!results.length && <li className="palette-empty muted">Nothing matches “{q}”.</li>}
      </ul>
    </dialog>
  );
}
