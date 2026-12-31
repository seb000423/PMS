// 배포 환경은 Postgres(DATABASE_URL), 내 PC와 테스트는 파일로 저장하는 PGlite를 쓴다. SQL은 같다.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, login TEXT NOT NULL, name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','member')), hash TEXT NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS users_login ON users (lower(login));
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires DOUBLE PRECISION NOT NULL);
  CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until DOUBLE PRECISION NOT NULL);
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, model TEXT NOT NULL, upload_id INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS uploads (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    filename TEXT NOT NULL, user_name TEXT NOT NULL, at DOUBLE PRECISION NOT NULL, changes TEXT, file BYTEA NOT NULL);
  ALTER TABLE uploads ADD COLUMN IF NOT EXISTS web BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE uploads ADD COLUMN IF NOT EXISTS undo BYTEA;
  CREATE TABLE IF NOT EXISTS people (id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_key TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, user_id INTEGER NOT NULL, user_name TEXT NOT NULL,
    at DOUBLE PRECISION NOT NULL, ready BOOLEAN NOT NULL DEFAULT FALSE);
  ALTER TABLE attachments ADD COLUMN IF NOT EXISTS url TEXT;
  ALTER TABLE attachments ADD COLUMN IF NOT EXISTS kind TEXT;
  CREATE TABLE IF NOT EXISTS attachment_parts (
    attachment_id INTEGER NOT NULL REFERENCES attachments(id) ON DELETE CASCADE, n INTEGER NOT NULL, data BYTEA NOT NULL, PRIMARY KEY (attachment_id, n));
  CREATE INDEX IF NOT EXISTS attachments_project ON attachments (project_id);
  ALTER TABLE people ADD COLUMN IF NOT EXISTS color TEXT;
  CREATE INDEX IF NOT EXISTS uploads_project ON uploads (project_id, id);
`;

const wrap = (client) => ({
  all: async (sql, ...p) => (await client.query(sql, p)).rows,
  get: async (sql, ...p) => (await client.query(sql, p)).rows[0],
});

export async function openDb({ url, dir }) {
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    const { attachDatabasePool } = await import('@vercel/functions');
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    pool.on('error', (e) => console.error('데이터베이스 연결이 끊겼습니다.', e.message));
    if (process.env.VERCEL) attachDatabasePool(pool);
    db = {
      ...wrap(pool),
      close: () => pool.end(),
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const r = await fn(wrap(c)); await c.query('COMMIT'); return r; }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      },
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    if (dir) (await import('node:fs')).mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir ?? undefined);
    db = { ...wrap(lite), close: () => lite.close(), tx: (fn) => lite.transaction((c) => fn(wrap(c))) };
  }
  // 여러 서버가 동시에 처음 켜져도 표를 한 번만 만들게 잠근다.
  await db.tx(async (t) => {
    await t.all('SELECT pg_advisory_xact_lock(726001)');
    for (const s of SCHEMA.split(';')) if (s.trim()) await t.all(s);
  });
  return db;
}
