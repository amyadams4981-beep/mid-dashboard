// Dashboard server: real sign-in, serves the app and the saved Google Ads data.
// No Claude involved. Run: node server.mjs   then open http://localhost:8850
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(HERE, 'data');
fs.mkdirSync(DATA, { recursive: true });
const PORT = +process.env.PORT || 8850;
const HOST = process.env.HOST || '127.0.0.1';
const CLOUD = !!process.env.GOOGLE_ADS_TOKENS;
const SESSION_HOURS = 12;

const secretPath = path.join(DATA, 'secret.key');
if (!process.env.SESSION_SECRET && !fs.existsSync(secretPath)) fs.writeFileSync(secretPath, crypto.randomBytes(32).toString('hex'));
const SECRET = process.env.SESSION_SECRET || fs.readFileSync(secretPath, 'utf8').trim();

const loadUsers = () => process.env.USERS_JSON ? JSON.parse(process.env.USERS_JSON) : JSON.parse(fs.readFileSync(path.join(HERE, 'users.json'), 'utf8'));
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const makeToken = (u) => { const p = Buffer.from(JSON.stringify({ u, exp: Date.now() + SESSION_HOURS * 3600e3 })).toString('base64url'); return p + '.' + sign(p); };
const readToken = (t) => {
  if (!t || !t.includes('.')) return null;
  const [p, s] = t.split('.');
  const good = Buffer.from(sign(p)); const got = Buffer.from(s);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp > Date.now() ? o.u : null;
};
const cookieOf = (req, n) => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(n + '='))?.slice(n.length + 1);
const userOf = (req) => { const name = readToken(cookieOf(req, 'sid')); if (!name) return null; const u = loadUsers()[name]; return u ? { username: name, ...u } : null; };

const fails = new Map(); // ip -> [timestamps]
const tooMany = (ip) => { const a = (fails.get(ip) || []).filter(t => Date.now() - t < 60e3); fails.set(ip, a); return a.length >= 5; };

const send = (res, code, body, type = 'application/json', extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 5e4) { no(new Error('big')); req.destroy(); } }); req.on('end', () => ok(b)); });

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const ip = req.socket.remoteAddress;
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) return send(res, 200, fs.readFileSync(path.join(HERE, 'public/index.html')), 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain');
    if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') return send(res, 200, fs.readFileSync(path.join(HERE, 'public/manifest.webmanifest')), 'application/manifest+json');

    if (req.method === 'POST' && url.pathname === '/api/login') {
      if (tooMany(ip)) return send(res, 429, { error: 'Too many tries. Wait a minute and try again.' });
      const { username, password } = JSON.parse(await readBody(req) || '{}');
      const u = loadUsers()[String(username || '').trim().toLowerCase()];
      let ok = false;
      if (u) { const [salt, hash] = u.pw.split(':'); const h = crypto.scryptSync(String(password || ''), Buffer.from(salt, 'hex'), 32); ok = crypto.timingSafeEqual(h, Buffer.from(hash, 'hex')); }
      if (!ok) { fails.get(ip).push(Date.now()); return send(res, 401, { error: 'Username or password is not right.' }); }
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': `sid=${makeToken(String(username).trim().toLowerCase())}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_HOURS * 3600}${secure}` });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': 'sid=; HttpOnly; Path=/; Max-Age=0' });

    const user = userOf(req);
    if (!user) return send(res, 401, { error: 'Not signed in' });
    if (req.method === 'GET' && url.pathname === '/api/me') return send(res, 200, { username: user.username, name: user.name, role: user.role, clinics: user.clinics });
    if (req.method === 'GET' && url.pathname === '/api/data') {
      const meta = fs.existsSync(path.join(DATA, 'meta.json')) ? JSON.parse(fs.readFileSync(path.join(DATA, 'meta.json'), 'utf8')) : { clinics: {} };
      const all = fs.readdirSync(DATA).filter(f => /^[a-z]+\.json$/.test(f) && f !== 'meta.json').map(f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')));
      const mine = all.filter(c => user.clinics === 'all' || user.clinics.includes(c.k));
      return send(res, 200, { pulledAt: meta.pulledAt, status: Object.fromEntries(mine.map(c => [c.k, { ok: meta.clinics[c.k]?.ok !== false, lastRead: meta.clinics[c.k]?.lastRead, error: meta.clinics[c.k]?.error }])), clinics: mine });
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) { send(res, 500, { error: 'Server error' }); console.error(e.message); }
}).listen(PORT, HOST, () => console.log('Dashboard on http://' + HOST + ':' + PORT));

// Cloud mode: this server also runs the hourly Google Ads pull itself (no disk needed, Google keeps the history).
if (CLOUD && process.env.AUTO_PULL !== '0') {
  const { runPull } = await import('./pull.mjs');
  let busy = false;
  const go = async (full) => { if (busy) return; busy = true; try { await runPull({ full }); } catch (e) { console.error('pull failed:', String(e.message).slice(0, 200)); } busy = false; };
  const hasData = fs.readdirSync(DATA).some(f => /^[a-z]+.json$/.test(f) && f !== 'meta.json');
  go(!hasData);
  const next = () => { const n = new Date(); const t = new Date(n); t.setMinutes(7, 0, 0); if (t <= n) t.setHours(t.getHours() + 1); return t - n; };
  const loop = () => setTimeout(async () => { await go(false); loop(); }, next());
  loop();
}
