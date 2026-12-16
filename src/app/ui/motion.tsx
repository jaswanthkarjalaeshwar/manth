"use client";
// Manth interaction kit. Every piece is a real control first: keyboard reachable, reduced-motion safe.
import { useEffect, useRef, useState, type ReactNode } from "react";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

/** Magnetic: the child drifts toward the cursor when it comes close, then springs back. */
export function Magnetic({ children, strength = 0.28, radius = 90 }: { children: ReactNode; strength?: number; radius?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || !fine()) return;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const near = Math.hypot(dx, dy) < Math.max(r.width, r.height) / 2 + radius;
      el.style.transform = near ? `translate(${dx * strength}px, ${dy * strength}px)` : "";
    };
    const reset = () => (el.style.transform = "");
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", reset);
    };
  }, [strength, radius]);
  return <span ref={ref} className="magnetic">{children}</span>;
}

/** Hold to confirm: destructive actions fill while held; letting go early cancels. Enter/Space work too. */
export function HoldButton({ label, doneLabel = "Done", onConfirm, ms = 1100, className = "" }: { label: string; doneLabel?: string; onConfirm: () => void; ms?: number; className?: string }) {
  const [p, setP] = useState(0);
  const [done, setDone] = useState(false);
  const raf = useRef(0);
  const start = useRef(0);
  const begin = () => {
    if (done) return;
    start.current = performance.now();
    const tick = (t: number) => {
      const v = Math.min(1, (t - start.current) / (reduced() ? 300 : ms));
      setP(v);
      if (v >= 1) {
        setDone(true);
        onConfirm();
      } else raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const end = () => {
    cancelAnimationFrame(raf.current);
    if (!done) setP(0);
  };
  return (
    <button
      type="button"
      className={`hold ${className}`}
      style={{ ["--p" as string]: p }}
      onPointerDown={begin}
      onPointerUp={end}
      onPointerLeave={end}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && (e.preventDefault(), begin())}
      onKeyUp={(e) => (e.key === "Enter" || e.key === " ") && end()}
      aria-label={`${label} (press and hold)`}
    >
      <span className="hold-fill" aria-hidden="true" />
      <span className="hold-label">{done ? doneLabel : p > 0 ? "Keep holding…" : label}</span>
    </button>
  );
}

/** Liquid save: the mark fills like liquid when saved. */
export function LiquidSave({ saved, onToggle, label }: { saved: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" className={`liquid ${saved ? "is-on" : ""}`} aria-pressed={saved} onClick={onToggle} aria-label={saved ? `Unsave ${label}` : `Save ${label}`} title={saved ? "Saved" : "Save"}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <defs>
          <clipPath id="liquid-clip">
            <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z" />
          </clipPath>
        </defs>
        <g clipPath="url(#liquid-clip)">
          <rect className="liquid-level" x="0" y="0" width="24" height="24" />
        </g>
        <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <span className="liquid-text">{saved ? "Saved" : "Save"}</span>
    </button>
  );
}

/** Velocity tilt: a card leans in the direction and speed the pointer moves across it. */
export function useVelocityTilt<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || !fine()) return;
    let lx = 0,
      ly = 0,
      lt = 0,
      raf = 0;
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      const dt = Math.max(16, now - lt);
      const vx = lt ? (e.clientX - lx) / dt : 0;
      const vy = lt ? (e.clientY - ly) / dt : 0;
      lx = e.clientX;
      ly = e.clientY;
      lt = now;
      const rx = Math.max(-8, Math.min(8, -vy * 9));
      const ry = Math.max(-8, Math.min(8, vx * 9));
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => (el.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg)`));
    };
    const onLeave = () => {
      lt = 0;
      el.style.transform = "";
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, []);
  return ref;
}

/** Press ripple: a soft light spreads from the exact point pressed on any .btn or .press element. */
export function PressRipple() {
  useEffect(() => {
    if (reduced()) return;
    const onDown = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".btn, .press");
      if (!el || el.hasAttribute("disabled")) return;
      const r = el.getBoundingClientRect();
      const s = document.createElement("span");
      s.className = "ripple";
      const size = Math.max(r.width, r.height) * 2;
      s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      el.appendChild(s);
      window.setTimeout(() => s.remove(), 650);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);
  return null;
}

/** Reveal on scroll: adds .in when the element enters the viewport (once). */
export function useInView<T extends HTMLElement>(threshold = 0.35) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced()) return setInView(true);
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && (setInView(true), io.disconnect()), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, inView] as const;
}
