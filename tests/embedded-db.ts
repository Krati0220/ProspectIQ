// Test adapter. The app runs its normal SQL on embedded PostgreSQL in a single test connection.
import { PGlite } from "@electric-sql/pglite";
const engine = new PGlite();
class Pool {
  on() {}
  async query(sql: string, params?: unknown[]) {
    if (sql.startsWith("CREATE TABLE") && !params) {
      await engine.exec(sql);
      return { rowCount: 0, rows: [] };
    }
    const r = await engine.query(sql, params);
    return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
  }
  async connect() {
    return { query: this.query.bind(this), release() {} };
  }
  async end() {
    await engine.close();
  }
}
export default { Pool };
