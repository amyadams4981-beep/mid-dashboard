// Assembles public/index.html from the style block and public/app.js.txt
import fs from 'node:fs';
const tpl = fs.readFileSync(process.argv[2], 'utf8');
const style = tpl.match(/<style>[\s\S]*?<\/style>/)[0];
const js = fs.readFileSync('public/app.js.txt', 'utf8');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0d7c88"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="manifest" href="/manifest.webmanifest"><title>Practice Dashboard</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Sora:wght@500;600;700&display=swap">${style}</head><body><div class="app" id="app"></div><script>${js}</script></body></html>`;
fs.writeFileSync('public/index.html', html); console.log('index.html', html.length);
