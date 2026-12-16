// Scans files that would be committed for secret-like strings. Not a replacement for Gitleaks; a local floor.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
const files = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" }).split("\n").filter(Boolean);
const P = [/gh[pousr]_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /sk-[A-Za-z0-9_-]{20,}/, /sk-ant-[A-Za-z0-9_-]{20,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /xox[abprs]-[A-Za-z0-9-]{10,}/];
const ALLOW = [/^tests\//]; // tests contain deliberately fake secrets to prove redaction
const hits = [];
for (const f of files) {
  if (ALLOW.some((a) => a.test(f)) || /\.(png|jpg|ico|woff2?)$/.test(f)) continue;
  let t; try { t = readFileSync(f, "utf8"); } catch { continue; }
  for (const p of P) if (p.test(t)) hits.push(`${f}: ${p}`);
}
if (files.some((f) => /^\.env(\.|$)/.test(f) && f !== ".env.example")) hits.push("an .env file would be committed");
if (hits.length) { console.error("Secret scan FAILED:\n" + hits.join("\n")); process.exit(1); }
console.log(`Secret scan passed: ${files.length} committable files, no secret-like strings, no .env files.`);
