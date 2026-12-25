// The public website is a recorded demo. It has no keys, no database and no way to start a search.
// A Vercel deployment is always the demo, so a forgotten setting can never put a live version online.
export const publicDemo = (env: Record<string, string | undefined> = process.env) => env.MANTH_PUBLIC_DEMO === "1" || env.VERCEL === "1";

/** The two searches that were kept in full. */
export const RECORDED_RUNS = ["run_610a85705f104702", "run_c1d31a2ea4354e65"] as const;

/** Everything a visitor of the demo may ask for. All other addresses do not exist there. */
export function demoAllows(path: string, method = "GET") {
  if (method !== "GET" && method !== "HEAD") return false;
  if (path === "/" || path === "/icon.svg" || path === "/api/img") return true;
  if (path.startsWith("/_next/static/") || path.startsWith("/_next/image")) return true;
  if (/^\/searches\/e\d{2}$/.test(path)) return true;
  const run = /^(?:\/runs\/(run_[a-f0-9]{16})|\/api\/runs\/(run_[a-f0-9]{16})\/export)$/.exec(path);
  return !!run && (RECORDED_RUNS as readonly string[]).includes(run[1] ?? run[2]!);
}
