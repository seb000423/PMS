// Vercel 함수. /api/* 요청이 모두 여기로 온다. (vercel.json의 rewrites)
import { createApp } from '../src/app.js';

let app;
const start = () => createApp({ url: process.env.DATABASE_URL, setupCode: process.env.SETUP_CODE ?? '', secureCookie: true });

export default {
  async fetch(req) {
    const fail = (error) => Response.json({ error }, { status: 503, headers: { 'cache-control': 'no-store' } });
    if (!process.env.DATABASE_URL) return fail('데이터베이스가 연결되지 않았습니다. Vercel의 Storage에서 Neon을 연결한 뒤 다시 배포해 주세요.');
    let ready;
    try { ready = await (app ??= start()); } catch (e) {
      app = undefined; console.error(e);
      return fail('데이터베이스에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    }
    const url = new URL(req.url);
    const rest = url.searchParams.get('__path');
    return ready.fetch(req, { path: rest === null ? url.pathname : `/api/${rest}`, ip: req.headers.get('x-real-ip') ?? '' });
  },
};
