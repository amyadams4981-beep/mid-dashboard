// Read-only Google Ads pull for the 10 MID clinics. No Claude involved.
// Usage: node pull.mjs            (light: last 3 days, full once a day)
//        node pull.mjs --full     (re-read the whole history)
//        node pull.mjs --only wn  (one clinic)
// Saves data/<clinic>.json and data/meta.json. Never changes anything in Google Ads.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CFG = JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8'));
const DATA = process.env.DATA_DIR || path.join(HERE, 'data');
const { customerFor } = await import(process.env.GOOGLE_ADS_TOKENS ? './ads.mjs' : '../daily-monitor/lib/auth.mjs');

export async function runPull({ full = false, only = null } = {}) {
fs.mkdirSync(DATA, { recursive: true });
const FULL = full, ONLY = only;
let requests = 0;
const dateIn = (tz, d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const metaPath = path.join(DATA, 'meta.json');
const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : { clinics: {} };

const results = {};
for (const c of CFG.clinics) {
  if (ONLY && c.k !== ONLY) continue;
  const file = path.join(DATA, c.k + '.json');
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const m = meta.clinics[c.k] || {};
  try {
    const q = async (gaql) => { requests++; return customerFor(c.cid, CFG.login_customer_id)(gaql); };
    let tz = prev?.tz;
    if (!tz) tz = (await q('SELECT customer.time_zone FROM customer LIMIT 1'))[0].customer.time_zone;
    const today = dateIn(tz);
    const fullDue = FULL || !prev || !m.lastFull || (Date.now() - Date.parse(m.lastFull) > 20 * 3600e3);
    const from = addDays(today, -(fullDue ? CFG.history_days : CFG.light_days));
    const hFrom = addDays(today, -(CFG.hourly_days - 1));
    const hFromLight = addDays(today, -(CFG.light_days));

    const days = prev?.days || {};
    const dayRows = await q(`SELECT segments.date, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM customer WHERE segments.date BETWEEN '${from}' AND '${today}'`);
    for (const x of dayRows) {
      const d = x.segments.date;
      days[d] = { ...(days[d] || {}), cost: Math.round(x.metrics.cost_micros / 1e4) / 100, clicks: +x.metrics.clicks, imp: +x.metrics.impressions, conv: Math.round(+x.metrics.conversions * 10) / 10 };
    }
    // booking / Boxly / thank-you per day, from conversion action names
    const bkRe = c.booking.map(r => new RegExp(r)), bxRe = new RegExp(CFG.boxly), tyRe = new RegExp(CFG.thanks, 'i');
    const acc = {};
    const bucket = (s, d, h) => { const k = d + (h == null ? '' : '|' + h); return (s[k] = s[k] || { bk: bkRe.map(() => 0), bx: 0, ty: {} }); };
    const feed = (s, d, h, name, v) => {
      if (v <= 0) return; const b = bucket(s, d, h);
      bkRe.forEach((re, i) => { if (re.test(name)) b.bk[i] += v; });
      if (bxRe.test(name)) b.bx += v;
      if (tyRe.test(name)) b.ty[name] = (b.ty[name] || 0) + v;
    };
    const resolve = (b) => ({ bk: b.bk.length ? Math.max(...b.bk) : 0, bx: b.bx, ty: Object.values(b.ty).length ? Math.max(...Object.values(b.ty)) : 0 });
    const actRows = await q(`SELECT segments.date, segments.conversion_action_name, metrics.all_conversions FROM customer WHERE segments.date BETWEEN '${from}' AND '${today}'`);
    for (const x of actRows) feed(acc, x.segments.date, null, x.segments.conversion_action_name, x.metrics.all_conversions);
    for (const d of Object.keys(days)) if (d >= from) { const r = acc[d] ? resolve(acc[d]) : { bk: 0, bx: 0, ty: 0 }; Object.assign(days[d], { bk: Math.round(r.bk * 10) / 10, bx: Math.round(r.bx * 10) / 10, ty: Math.round(r.ty * 10) / 10 }); }

    // hourly cost and hourly booking/Boxly/thank-you
    const hf = fullDue ? hFrom : hFromLight;
    const hourRows = await q(`SELECT segments.date, segments.hour, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${hf}' AND '${today}'`);
    const hacc = {}, hours = {};
    for (const x of hourRows) { const d = x.segments.date; (hours[d] = hours[d] || Array.from({ length: 24 }, () => ({ c: 0, b: 0, x: 0, t: 0 })))[+x.segments.hour].c += x.metrics.cost_micros / 1e6; }
    const hActRows = await q(`SELECT segments.date, segments.hour, segments.conversion_action_name, metrics.all_conversions FROM customer WHERE segments.date BETWEEN '${hf}' AND '${today}'`);
    for (const x of hActRows) feed(hacc, x.segments.date, x.segments.hour, x.segments.conversion_action_name, x.metrics.all_conversions);
    for (const [d, arr] of Object.entries(hours)) {
      for (let h = 0; h < 24; h++) { const r = hacc[d + '|' + h] ? resolve(hacc[d + '|' + h]) : { bk: 0, bx: 0, ty: 0 }; arr[h] = { c: Math.round(arr[h].c * 100) / 100, b: Math.round(r.bk * 10) / 10, x: Math.round(r.bx * 10) / 10, t: Math.round(r.ty * 10) / 10 }; }
      days[d] = { ...(days[d] || {}), h: arr };
    }
    // drop hourly arrays older than the hourly window
    for (const d of Object.keys(days)) if (d < hFrom) delete days[d].h;

    // calls (no caller numbers are requested or saved)
    const callRows = await q(`SELECT call_view.start_call_date_time, call_view.call_duration_seconds, call_view.call_tracking_display_location, call_view.call_status, campaign.name FROM call_view WHERE call_view.start_call_date_time >= '${from} 00:00:00'`);
    const oldCalls = (prev?.calls || []).filter(x => x.date < from);
    const calls = callRows.map(x => {
      const [d, t] = x.call_view.start_call_date_time.split(' ');
      return { date: d, time: t.slice(0, 5), src: String(x.call_view.call_tracking_display_location) === '2' ? 'A' : 'W', camp: x.campaign.name, dur: +x.call_view.call_duration_seconds, ans: String(x.call_view.call_status) === '3' ? 1 : 0 };
    });
    const out = { k: c.k, name: c.name, city: c.city, tz, today, days, calls: [...oldCalls, ...calls].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)) };
    fs.writeFileSync(file, JSON.stringify(out));
    meta.clinics[c.k] = { lastRead: new Date().toISOString(), ok: true, lastFull: fullDue ? new Date().toISOString() : m.lastFull, tz };
    results[c.k] = `ok  days=${Object.keys(days).length} calls=${out.calls.length}${fullDue ? ' (full)' : ''}`;
  } catch (e) {
    const msg = String(e?.errors?.[0]?.message || e.message || e).slice(0, 160);
    meta.clinics[c.k] = { ...(meta.clinics[c.k] || {}), ok: false, error: msg, lastTry: new Date().toISOString() };
    results[c.k] = 'FAILED ' + msg;
  }
}
meta.pulledAt = new Date().toISOString();
meta.lastRequests = requests;
meta.requestLog = [...(meta.requestLog || []).filter(r => Date.now() - Date.parse(r.t) < 24 * 3600e3), { t: new Date().toISOString(), n: requests }];
fs.writeFileSync(metaPath, JSON.stringify(meta, null, 1));
for (const [k, v] of Object.entries(results)) console.log(k.padEnd(4), v);
console.log('requests this run:', requests, '| last 24h:', meta.requestLog.reduce((a, r) => a + r.n, 0));
return results;
}

import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  await runPull({ full: args.includes('--full'), only: args.includes('--only') ? args[args.indexOf('--only') + 1] : null });
}
