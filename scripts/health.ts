// Health check without the web server: config, database, migrations, fixture presence.
import { existsSync } from "node:fs";
import { describeConfig } from "../src/core/config.ts";
import { openDb } from "../src/core/db.ts";
import { countGraph } from "../src/graph/store.ts";
import { FIXTURE_FILE } from "../src/discovery/runner.ts";

const cfg = describeConfig();
const db = await openDb(process.env.MANTH_DATA_DIR || ".data/pglite");
const [row] = await db.query<{ v: string }>("SELECT version() v");
const migrations = (await db.query<{ id: string }>("SELECT id FROM schema_migrations")).map((r) => r.id);
console.log(JSON.stringify({ config: cfg, database: row?.v.split(" on ")[0], migrations, graph: await countGraph(db), fixture: existsSync(FIXTURE_FILE) }, null, 2));
await db.close();
if (!cfg.ok) process.exit(2);
