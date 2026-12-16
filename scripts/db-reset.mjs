// Deletes the local database directory. Asks for confirmation unless --yes is passed.
import { rmSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
const dir = resolve(process.env.MANTH_DATA_DIR || ".data/pglite");
if (!existsSync(dir)) { console.log("Nothing to reset:", dir); process.exit(0); }
if (!process.argv.includes("--yes")) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question(`Delete all local Manth data in ${dir}? Type yes: `);
  rl.close();
  if (a.trim() !== "yes") { console.log("Cancelled."); process.exit(0); }
}
rmSync(dir, { recursive: true, force: true });
console.log("Deleted", dir);
