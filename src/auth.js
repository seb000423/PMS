import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const kdf = promisify(scrypt);
const SESSION_MS = 7 * 864e5;
const WINDOW_MS = 10 * 60e3;
const MAX_FAILS = 10;

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await kdf(pw, salt, 64)).toString('hex')}`;
}
export const sameText = (a, b) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
export async function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':').map((s) => Buffer.from(s, 'hex'));
  return timingSafeEqual(await kdf(pw, salt, 64), hash);
}
// 없는 아이디도 같은 시간이 걸리게 해서 아이디가 있는지 드러나지 않게 한다.
const dummy = hashPassword(randomBytes(8).toString('hex'));

const digest = (t) => createHash('sha256').update(t).digest('hex');

export function createAuth(db) {
  return {
    /** 시도 횟수를 비밀번호 확인 전에 먼저 센다. 막혔으면 true */
    async tooMany(key) {
      const now = Date.now();
      await db.all('DELETE FROM attempts WHERE until < $1', now);
      const r = await db.get(`INSERT INTO attempts (key, n, until) VALUES ($1, 1, $2)
        ON CONFLICT (key) DO UPDATE SET n = attempts.n + 1, until = CASE WHEN attempts.n >= ${MAX_FAILS} THEN attempts.until ELSE EXCLUDED.until END RETURNING n`, digest(key), now + WINDOW_MS);
      return r.n > MAX_FAILS;
    },
    clear: (key) => db.all('DELETE FROM attempts WHERE key = $1', digest(key)),
    async login(login, pw, ip) {
      const key = `login|${ip}|${login.toLowerCase()}`;
      if (await this.tooMany(key)) return { locked: true };
      const user = await db.get('SELECT * FROM users WHERE lower(login) = lower($1)', login);
      const ok = await checkPassword(pw, user?.hash ?? (await dummy));
      if (!user || !ok) return {};
      await this.clear(key);
      return { token: await this.issue(user.id) };
    },
    async issue(userId) {
      await db.all('DELETE FROM sessions WHERE expires < $1', Date.now());
      const token = randomBytes(32).toString('base64url');
      await db.all('INSERT INTO sessions VALUES ($1,$2,$3)', digest(token), userId, Date.now() + SESSION_MS);
      return token;
    },
    async user(token) {
      if (!token) return null;
      return (await db.get(`SELECT u.id, u.login, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = $1 AND s.expires > $2`, digest(token), Date.now())) ?? null;
    },
    async logout(token) { if (token) await db.all('DELETE FROM sessions WHERE token = $1', digest(token)); },
    maxAge: SESSION_MS / 1000,
  };
}
