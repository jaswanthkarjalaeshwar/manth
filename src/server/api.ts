// Shared HTTP helpers for route handlers. Local MVP has no accounts, so it must stay on loopback:
// requests with a non-loopback Host (DNS rebinding) or a cross-origin Origin on writes are refused.
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ConfigError } from "../core/config.ts";
import { getDb } from "../core/db.ts";
import { publicDemo } from "../demo/mode.ts";
import { ensureWorker } from "../discovery/runner.ts";

const LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

export function guard(req: Request, write = false): NextResponse | null {
  /* The public demo has no private routes at all. */
  if (publicDemo()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const host = req.headers.get("host") ?? "";
  if (!LOOPBACK.test(host)) return NextResponse.json({ error: "Manth's local MVP only serves loopback." }, { status: 403 });
  if (write) {
    const origin = req.headers.get("origin");
    if (origin) {
      try {
        if (new URL(origin).host !== host) return NextResponse.json({ error: "Cross-origin request refused." }, { status: 403 });
      } catch {
        return NextResponse.json({ error: "Invalid origin." }, { status: 403 });
      }
    }
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > 32_000) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  }
  return null;
}

export async function db() {
  ensureWorker(getDb);
  return getDb();
}

export function fail(e: unknown) {
  if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Invalid request", issues: e.issues.map((i) => i.message) }, { status: 400 });
  if (e instanceof ConfigError) return NextResponse.json({ error: e.message, missing: e.missing }, { status: 409 });
  console.error("[manth api]", (e as Error).message);
  return NextResponse.json({ error: "Something went wrong on the local server." }, { status: 500 });
}

export const ID = /^run_[a-f0-9]{16}$/;
