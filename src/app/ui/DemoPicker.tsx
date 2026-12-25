"use client";
// Stands where the search box is on the public demo. Every entry is a real recorded search.
import { useState } from "react";

export type DemoList = { full: { id: string; idea: string; parts: number }[]; listed: { id: string; idea: string; found: number }[] };
export const SOURCE = "https://github.com/jaswanthkarjalaeshwar/manth";

export function DemoPicker({ demo }: { demo: DemoList }) {
  const [all, setAll] = useState(false);
  const rest = all ? demo.listed : demo.listed.slice(0, 5);
  return (
    <div className="dp">
      <h2>Pick an idea. See what Manth found.</h2>
      <p className="dp-note">These are real searches from 16 December 2026. To search your own idea, <a href={SOURCE}>run Manth on your computer</a>.</p>
      <ul className="dp-full">
        {demo.full.map((s) => (
          <li key={s.id}><a href={`/runs/${s.id}`}><span>{s.idea}</span><small>{s.parts} projects, with the code</small></a></li>
        ))}
      </ul>
      <ul className="dp-rest">
        {rest.map((s) => (
          <li key={s.id}><a href={`/searches/${s.id}`}><span>{s.idea}</span><small className="num">{s.found}</small></a></li>
        ))}
      </ul>
      {!all && <button type="button" className="dp-more" onClick={() => setAll(true)}>Show all {demo.full.length + demo.listed.length} searches</button>}
    </div>
  );
}
