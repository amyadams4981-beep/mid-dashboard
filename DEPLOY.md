# Moving the dashboard to a cloud host (free test: Render)

The code is cloud-ready: with the environment values below it pulls Google Ads by itself every hour
(at :07), keeps no files that matter (Google keeps the history; a restart triggers a full re-read in about
1 minute), and needs no Claude.

## Environment values (made by `node make-cloud-env.mjs`, then delete cloud-env.txt)
GOOGLE_ADS_TOKENS, USERS_JSON, SESSION_SECRET, HOST=0.0.0.0   (PORT is set by the host)

## Steps (Render free)
1. Put this folder in a private GitHub repo (node_modules, data, users.json are ignored by .gitignore).
2. render.com -> New -> Web Service -> pick the repo. Runtime Node. Build: `npm install`. Start: `npm start`. Plan: Free.
3. Environment -> paste the four lines from cloud-env.txt. Delete the file.
4. Deploy. The address looks like https://<name>.onrender.com. First open may say "Loading data" for ~1 minute.
5. Free plan sleeps after 15 min idle. To keep the hourly pull running, add a free uptimerobot.com monitor on
   https://<name>.onrender.com/healthz every 5 minutes.

## Limits of the free test
Singapore region, sleeps when idle, 750 free hours a month. Move to a paid always-on plan (about US$7 a month)
or a Sydney host when clients depend on it.
