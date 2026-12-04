// Builds ONE password-protected HTML file with a snapshot of the data, to email or share.
// Opens by double-click in any browser, no server, no Google access, no Claude.
// The data is encrypted (AES-GCM, key from the password via PBKDF2) and decrypted in the browser.
// Usage: node build-share.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, 'data');
const meta = JSON.parse(fs.readFileSync(path.join(DATA, 'meta.json'), 'utf8'));
const clinics = fs.readdirSync(DATA).filter(f => /^[a-z]+\.json$/.test(f) && f !== 'meta.json').map(f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')));
const payload = JSON.stringify({
  me: { username: 'viewer', name: 'Team viewer', role: 'team', clinics: 'all' },
  data: { pulledAt: meta.pulledAt, status: Object.fromEntries(clinics.map(c => [c.k, { ok: true, lastRead: meta.clinics[c.k]?.lastRead }])), clinics }
});

const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
let password = ''; for (let i = 0; i < 12; i++) password += alphabet[crypto.randomInt(alphabet.length)];
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(password, salt, 200000, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const enc = Buffer.concat([c.update(payload, 'utf8'), c.final()]);
const blob = Buffer.concat([salt, iv, enc, c.getAuthTag()]).toString('base64'); // WebCrypto expects ciphertext||tag

const app = fs.readFileSync(path.join(HERE, 'public/app.js.txt'), 'utf8').replace(/\nboot\(\);\s*$/, '\n');
const base = fs.readFileSync(path.join(HERE, 'public/index.html'), 'utf8');
const style = base.match(/<style>[\s\S]*?<\/style>/)[0];
const when = new Date(meta.pulledAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' });

const gate = `
const BLOB='${blob}';
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function unlock(pw){const raw=b64(BLOB);const salt=raw.slice(0,16),iv=raw.slice(16,28),ct=raw.slice(28);
 const km=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:200000,hash:'SHA-256'},km,{name:'AES-GCM',length:256},false,['decrypt']);
 const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,ct);return JSON.parse(new TextDecoder().decode(pt))}
function gateScreen(msg){$app.innerHTML='<div class="login pad"><div class="brand">One Stop Dental Marketing</div><h1>Practice Dashboard</h1><p>Snapshot taken ${when}. Enter the password you were given to open it. This file does not update.</p><form id="g" class="login" style="padding:0;gap:14px"><div class="field"><label for="gp">Password</label><input id="gp" type="password" autocomplete="off" required></div><div class="err" role="alert">'+(msg||'')+'</div><button class="btn" type="submit">Open</button></form></div>';
 document.getElementById('g').onsubmit=async e=>{e.preventDefault();try{const s=await unlock(document.getElementById('gp').value);window.__S=s;
  window.fetch=async(p)=>({ok:true,status:200,json:async()=>p==='/api/me'?s.me:s.data});
  document.getElementById('snapbar').hidden=false;boot()}catch(x){gateScreen('That password is not right.')}}}
login=()=>gateScreen('');
if(!(window.crypto&&crypto.subtle))$app.innerHTML='<div class="login pad"><h1>Cannot open here</h1><p>Open this file in Chrome, Edge or Safari on your computer or phone.</p></div>';else gateScreen('');
`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0d7c88"><title>Practice Dashboard (snapshot)</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Sora:wght@500;600;700&display=swap">${style}<style>#snapbar{position:sticky;top:0;z-index:20;background:var(--warnbg);color:var(--warn);font-size:12px;text-align:center;padding:5px 10px}</style></head><body><div id="snapbar" hidden>Snapshot from ${when}. It does not update.</div><div class="app" id="app"></div><script>${app}${gate}</script></body></html>`;

const outDir = path.join(HERE, 'share'); fs.mkdirSync(outDir, { recursive: true });
const day = new Date().toISOString().slice(0, 10);
const out = path.join(outDir, `Practice-Dashboard-snapshot-${day}.html`);
fs.writeFileSync(out, html);
console.log('File:', out, '(' + Math.round(html.length / 1024) + ' KB)');
console.log('Password (shown once, not stored):', password);
