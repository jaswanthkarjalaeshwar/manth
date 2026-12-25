// Image proxy for GitHub avatars and repository preview cards. The browser only ever loads images from
// Manth itself (CSP img-src 'self'), so viewing results sends nothing to third parties from the page.
// Server-side: fixed hosts only, validated identifiers, size cap, disk cache.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { NextResponse } from "next/server";
import { assertFullName, assertLogin } from "../../../core/safety.ts";
import { guard } from "../../../server/api.ts";
import { publicDemo } from "../../../demo/mode.ts";
import { demoPicture } from "../../../demo/recorded.ts";

const CACHE = resolve(process.cwd(), ".data/img");
const MAX = 1_500_000;
const ALLOWED = new Set(["avatars.githubusercontent.com", "opengraph.githubassets.com"]);

async function fetchImage(url: string, hops = 2): Promise<{ type: string; body: Buffer } | null> {
  const u = new URL(url);
  if (u.protocol !== "https:" || !(ALLOWED.has(u.hostname) || (u.hostname === "github.com" && /^\/[A-Za-z0-9-]+\.png$/.test(u.pathname)))) return null;
  const res = await fetch(u, { redirect: "manual", headers: { "User-Agent": "manth-local" }, signal: AbortSignal.timeout(10_000) });
  if (res.status >= 300 && res.status < 400 && hops > 0) {
    const loc = res.headers.get("location");
    return loc ? fetchImage(new URL(loc, u).toString(), hops - 1) : null;
  }
  if (!res.ok) return null;
  const type = res.headers.get("content-type") ?? "";
  if (!/^image\/(png|jpeg|gif|webp)/.test(type)) return null;
  const body = Buffer.from(await res.arrayBuffer());
  return body.length > MAX ? null : { type, body };
}

export async function GET(req: Request) {
  const demo = publicDemo();
  const q = new URL(req.url).searchParams;
  if (demo && !demoPicture(q)) return new NextResponse(null, { status: 404 });
  const g = demo ? null : guard(req);
  if (g) return g;
  let url: string;
  try {
    if (q.get("avatar")) url = `https://github.com/${assertLogin(q.get("avatar"))}.png?size=96`;
    else if (q.get("repo")) url = `https://opengraph.githubassets.com/1/${assertFullName(q.get("repo"))}`;
    else return new NextResponse(null, { status: 400 });
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (demo) {
    /* Nothing is written on the public server. The network in front of it keeps the picture. */
    const img = await fetchImage(url).catch(() => null);
    if (!img) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(img.body), { headers: { "Content-Type": img.type, "Cache-Control": "public, max-age=86400, s-maxage=2592000", "X-Content-Type-Options": "nosniff" } });
  }
  const key = createHash("sha256").update(url).digest("hex").slice(0, 32);
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, key);
  let img: { type: string; body: Buffer } | null = null;
  if (existsSync(file) && existsSync(file + ".type")) img = { type: readFileSync(file + ".type", "utf8"), body: readFileSync(file) };
  else {
    img = await fetchImage(url).catch(() => null);
    if (img) {
      writeFileSync(file, img.body);
      writeFileSync(file + ".type", img.type);
    }
  }
  if (!img) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(img.body), { headers: { "Content-Type": img.type, "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}
