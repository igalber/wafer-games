import { DatabaseSync } from 'node:sqlite';

class Statement {
  private values: any[] = [];
  constructor(readonly sql: string) {}
  bind(...values: any[]) { this.values = values; return this; }
  run(db: DatabaseSync) { return { results: db.prepare(this.sql).all(...this.values) as Record<string, unknown>[] }; }
}

/** SQLite in memory in place of Cloudflare's D1, which is SQLite too. */
export function database() {
  const sqlite = new DatabaseSync(':memory:');
  const DB = {
    prepare: (sql: string) => new Statement(sql),
    batch: async (all: any[]) => {
      sqlite.exec('BEGIN');
      try {
        const results = (all as Statement[]).map((s) => s.run(sqlite));
        sqlite.exec('COMMIT');
        return results;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { sqlite, DB };
}
