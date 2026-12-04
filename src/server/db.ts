import pg from "pg";
import { readFile } from "node:fs/promises";
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 12,
  connectionTimeoutMillis: 12000,
});
pool.on("error", (e) =>
  console.error("Idle database connection failed", e.name),
);
export async function init() {
  if (!process.env.DATABASE_URL)
    throw new Error("Set DATABASE_URL before starting ProspectIQ.");
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  if (!process.env.DATABASE_URL_UNPOOLED) {
    await pool.query(schema);
    return;
  }
  const migration = new pg.Client({
    connectionString: process.env.DATABASE_URL_UNPOOLED,
    connectionTimeoutMillis: 12000,
  });
  try {
    await migration.connect();
    await migration.query(schema);
  } finally {
    await migration.end();
  }
}
export async function transaction<T>(work: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
