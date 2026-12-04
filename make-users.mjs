// Creates sign-ins. Passwords are stored only as salted scrypt hashes in users.json.
// Usage: node make-users.mjs   (makes kenneth, kevin, sai with fresh random passwords and prints them once)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const pw = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 12; i++) s += a[crypto.randomInt(a.length)]; return s; };
const hash = (p) => { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(p, salt, 32).toString('hex'); };
const people = [['kenneth', 'Kenneth'], ['kevin', 'Kevin'], ['sai', 'Sai']];
const users = {}, shown = [];
for (const [u, name] of people) { const p = pw(); users[u] = { name, role: 'team', clinics: 'all', pw: hash(p) }; shown.push(`${u.padEnd(8)} ${p}`); }
fs.writeFileSync(path.join(HERE, 'users.json'), JSON.stringify(users, null, 1));
console.log('Sign-ins created (shown once, not stored):\n' + shown.join('\n'));
