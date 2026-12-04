// Writes cloud-env.txt: the three values to paste into the host's "Environment" settings.
// It contains SECRETS. Paste it into the host, then DELETE cloud-env.txt.
import fs from 'node:fs';
import crypto from 'node:crypto';
const tok = JSON.parse(fs.readFileSync('D:/dental ppc agency/google-ads-tokens.json', 'utf8'));
const lines = [
  'GOOGLE_ADS_TOKENS=' + JSON.stringify({ client_id: tok.client_id, client_secret: tok.client_secret, developer_token: tok.developer_token, refresh_token: tok.refresh_token }),
  'USERS_JSON=' + JSON.stringify(JSON.parse(fs.readFileSync('users.json', 'utf8'))),
  'SESSION_SECRET=' + crypto.randomBytes(32).toString('hex'),
  'HOST=0.0.0.0'
];
fs.writeFileSync('cloud-env.txt', lines.join('\n') + '\n');
console.log('Wrote cloud-env.txt (' + lines.length + ' values). Paste into the host, then delete the file.');
