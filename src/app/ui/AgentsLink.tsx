"use client";
export function AgentsLink() {
  return (
    <button type="button" className="hud-linkbtn" onClick={() => window.dispatchEvent(new Event("manth:agents"))} aria-haspopup="dialog">
      Connect agent
    </button>
  );
}
