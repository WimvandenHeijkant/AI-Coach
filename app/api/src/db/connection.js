// Postgres pool and query helpers. Placeholders are positional ($1);
// camelCase identifiers in SQL must be double-quoted.
import pg from 'pg';

// The portable version puts another database here, which runs inside this process: see app/portable.
let pool = null;
export const useDatabase = (database) => { pool = database; };
const server = () => {
  if (pool) return pool;
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  pool.on('error', (err) => console.error('Postgres pool error:', err.message));
  return pool;
};

export const query = (text, params = []) => server().query(text, params);
export const queryOne = async (text, params = []) => (await query(text, params)).rows[0] ?? null;
export const closePool = () => server().end();

export async function tx(fn) {
  const client = await server().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
