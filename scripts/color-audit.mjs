// Fails if any color outside the palette below appears in source.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
// Manth identity v2 (2026-12-16): canvas, surface, ink, ember, night, ok, warn.
const ALLOWED = new Set(["fbfbfd", "ffffff", "111114", "e8541e", "0b0b0f", "11815a", "b25e09"]);
const bad = [];
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f);
  if (statSync(p).isDirectory()) return walk(p);
  if (!/\.(css|tsx?|svg)$/.test(f)) return;
  const text = readFileSync(p, "utf8");
  for (const m of text.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) if (!ALLOWED.has(m[1].toLowerCase())) bad.push(`${p}: #${m[1]}`);
  for (const m of text.matchAll(/\b(rgba?|hsla?|oklch|lab)\(/g)) bad.push(`${p}: ${m[0]}`);
  for (const m of text.matchAll(/linear-gradient|radial-gradient|conic-gradient/g)) bad.push(`${p}: ${m[0]}`);
  for (const m of text.matchAll(/:\s*(white|black|red|green|blue|gray|grey)\b/g)) bad.push(`${p}: named color ${m[1]}`);
});
walk("src");
if (bad.length) { console.error("Color audit FAILED:\n" + bad.join("\n")); process.exit(1); }
console.log("Color audit passed: only the seven identity tokens (canvas, surface, ink, ember, night, ok, warn).");
