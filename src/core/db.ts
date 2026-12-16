// Single data-access layer. Embedded PostgreSQL (PGlite) for local single-user MVP.
// Every query is parameterized. Swapping to a server Postgres changes only this file.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

export type Db = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Pick<Db, "query">) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

function wrap(pg: PGlite): Db {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await pg.query<T>(sql, params);
      return r.rows;
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
    async transaction<T>(fn: (tx: Pick<Db, "query">) => Promise<T>) {
      return pg.transaction(async (tx) =>
        fn({
          async query<R>(sql: string, params: unknown[] = []) {
            return (await tx.query<R>(sql, params)).rows;
          },
        }),
      );
    },
    close: () => pg.close(),
  };
}

const MIGRATIONS_DIR = resolve(process.cwd(), "migrations");

export async function migrate(db: Db) {
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await db.query<{ id: string }>("SELECT id FROM schema_migrations")).map((r) => r.id));
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    await db.exec(readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
    await db.query("INSERT INTO schema_migrations (id) VALUES ($1)", [f]);
    applied.push(f);
  }
  return applied;
}

/** Open a database. Pass "memory" for tests. */
export async function openDb(dataDir: string): Promise<Db> {
  let pg: PGlite;
  if (dataDir === "memory") pg = new PGlite();
  else {
    const dir = resolve(process.cwd(), dataDir);
    mkdirSync(dir, { recursive: true });
    pg = new PGlite(dir);
  }
  await pg.waitReady;
  const db = wrap(pg);
  await migrate(db);
  return db;
}

// One process-wide instance for the web server and in-process worker (PGlite is single-connection).
const g = globalThis as unknown as { __manthDb?: Promise<Db> };
export function getDb(dataDir = process.env.MANTH_DATA_DIR || ".data/pglite"): Promise<Db> {
  g.__manthDb ??= openDb(dataDir);
  return g.__manthDb;
}
