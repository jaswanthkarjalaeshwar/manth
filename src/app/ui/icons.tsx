// Authored icon set: 16px grid, 1.5 stroke, currentColor. Decorative unless labelled by the caller.
type P = { size?: number; className?: string };
const base = (size = 16) => ({
  width: size,
  height: size,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const IconSearch = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="7" cy="7" r="4.25" /><path d="M10.25 10.25 13.5 13.5" /></svg>
);
export const IconExternal = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M9.5 2.5h4v4" /><path d="M13.5 2.5 8 8" /><path d="M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" /></svg>
);
export const IconChevronDown = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="m4 6 4 4 4-4" /></svg>
);
export const IconClose = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="m4 4 8 8M12 4l-8 8" /></svg>
);
export const IconArrowLeft = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M13 8H3M7 4 3 8l4 4" /></svg>
);
export const IconExpand = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" /></svg>
);
export const IconCompare = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><rect x="2.5" y="2.5" width="4.5" height="11" rx="0.5" /><rect x="9" y="2.5" width="4.5" height="11" rx="0.5" /></svg>
);
export const IconCopy = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><rect x="5.5" y="5.5" width="8" height="8" rx="1" /><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></svg>
);
export const IconSort = ({ size, className, dir }: P & { dir: "asc" | "desc" | null }) => (
  <svg {...base(size ?? 12)} className={className}>
    <path d="m5 6 3-3 3 3" opacity={dir === "desc" ? 0.3 : 1} />
    <path d="m5 10 3 3 3-3" opacity={dir === "asc" ? 0.3 : 1} />
  </svg>
);
/** The pin mark: filled = source read at a pinned commit; hollow = documentation or claim only. */
export const PinMark = ({ filled, size = 9 }: { filled: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 9 9" aria-hidden className="pin">
    <rect x="0.75" y="0.75" width="7.5" height="7.5" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
