// PostgreSQL inside this process (PGlite), with the part of the interface of a pg pool that the app uses.
// There is one connection, so a transaction keeps everything else waiting until it is done.
import { PGlite, types } from '@electric-sql/pglite';

const asIs = (v) => v;
// The same types as the pg library gives.
const parsers = { [types.INT8]: asIs, [types.NUMERIC]: asIs, [types.DATE]: (v) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); } };
// pg sends every parameter as text and leaves the rest to the database.
const asText = (v) => (v == null || typeof v === 'string' ? v : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v));
const literal = (list) => `{${list.map((v) => (v == null ? 'NULL' : `"${String(v).replace(/(["\\])/g, '\\$1')}"`)).join(',')}}`;
const serializers = new Proxy({}, { get: (_t, oid) => (/^\d+$/.test(String(oid)) ? asText : undefined), has: (_t, oid) => /^\d+$/.test(String(oid)) });

export async function openDatabase(dir) {
  const lite = await PGlite.create(dir, { parsers, serializers });
  await lite.exec("SET TIME ZONE 'UTC'");
  let turn = Promise.resolve();
  const wait = () => {   // resolves to a function that lets the next one in
    let free;
    const mine = turn;
    turn = new Promise((ok) => { free = ok; });
    return mine.then(() => free);
  };
  const run = async (text, params = []) => {
    // without parameters there may be several statements, as in a migration
    if (!params.length) { const all = await lite.exec(text); const last = all.at(-1) ?? { rows: [] }; return { rows: last.rows, rowCount: last.affectedRows || last.rows.length }; }
    const result = await lite.query(text, params.map((p) => (Array.isArray(p) ? literal(p) : p)));
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
  };
  return {
    async query(text, params) { const free = await wait(); try { return await run(text, params); } finally { free(); } },
    async connect() { const free = await wait(); return { query: run, release: free }; },
    async end() { const free = await wait(); try { await lite.close(); } finally { free(); } },
  };
}
