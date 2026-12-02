'use strict';
// Статика + Web Push напоминания. Запуск: npm start
const http = require('http'), fs = require('fs'), path = require('path');
const webpush = require('web-push');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUB = path.join(__dirname, 'public');
fs.mkdirSync(DATA_DIR, { recursive: true });

// VAPID-ключи: из переменных окружения или создаются один раз и сохраняются
const keyFile = path.join(DATA_DIR, 'vapid.json');
let vapid = process.env.VAPID_PUBLIC && process.env.VAPID_PRIVATE
  ? { publicKey: process.env.VAPID_PUBLIC, privateKey: process.env.VAPID_PRIVATE } : null;
if (!vapid) {
  try { vapid = JSON.parse(fs.readFileSync(keyFile, 'utf8')); }
  catch { vapid = webpush.generateVAPIDKeys(); fs.writeFileSync(keyFile, JSON.stringify(vapid)); }
}
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', vapid.publicKey, vapid.privateKey);

const subFile = path.join(DATA_DIR, 'subs.json');
let subs = []; try { subs = JSON.parse(fs.readFileSync(subFile, 'utf8')); } catch {}
const saveSubs = () => fs.writeFileSync(subFile, JSON.stringify(subs));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function body(req) {
  return new Promise((res, rej) => {
    let b = ''; req.on('data', c => { b += c; if (b.length > 20000) { rej(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { res(JSON.parse(b || '{}')); } catch (e) { rej(e); } });
  });
}
const send = (res, code, txt, type = 'text/plain') => { res.writeHead(code, { 'content-type': type }); res.end(txt); };

async function push(sub, payload) {
  try { await webpush.sendNotification(sub.subscription, JSON.stringify(payload)); return true; }
  catch (e) { if (e.statusCode === 404 || e.statusCode === 410) { subs = subs.filter(s => s !== sub); saveSubs(); } else console.error('push error', e.statusCode || e.message); return false; }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/vapid') return send(res, 200, vapid.publicKey);
    if (req.method === 'POST' && url.pathname === '/api/subscribe') {
      const b = await body(req);
      if (!b.subscription?.endpoint || !Array.isArray(b.times) || !Array.isArray(b.days)) return send(res, 400, 'bad');
      const clean = {
        subscription: b.subscription,
        times: b.times.filter(t => /^\d\d:\d\d$/.test(t)).slice(0, 4),
        days: b.days.map(Number).filter(d => d >= 1 && d <= 7),
        tz: Intl.supportedValuesOf('timeZone').includes(b.tz) ? b.tz : 'Asia/Almaty',
        title: String(b.title || 'ЕНТ Тренер').slice(0, 60), body: String(b.body || 'Пора заниматься!').slice(0, 160), last: ''
      };
      subs = subs.filter(s => s.subscription.endpoint !== b.subscription.endpoint); subs.push(clean); saveSubs();
      return send(res, 200, 'ok');
    }
    if (req.method === 'POST' && url.pathname === '/api/unsubscribe') {
      const b = await body(req); subs = subs.filter(s => s.subscription.endpoint !== b.endpoint); saveSubs(); return send(res, 200, 'ok');
    }
    if (req.method === 'POST' && url.pathname === '/api/test') {
      const b = await body(req), s = subs.find(s => s.subscription.endpoint === b.endpoint);
      if (!s) return send(res, 404, 'no sub');
      return send(res, (await push(s, { title: s.title, body: s.body })) ? 200 : 502, 'done');
    }
    // статика
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[\/\\])+/, '');
    if (p.endsWith(path.sep) || p === '.') p = path.join(p, 'index.html');
    const file = path.join(PUB, p);
    if (!file.startsWith(PUB)) return send(res, 403, 'no');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'not found');
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=0' });
      res.end(buf);
    });
  } catch (e) { send(res, 400, 'error'); }
}).listen(PORT, () => console.log('ENT trainer on :' + PORT));

// каждую минуту проверяем, у кого сейчас время напоминания (в часовом поясе пользователя)
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
setInterval(() => {
  const now = new Date();
  for (const s of subs) {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: s.tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).reduce((o, p) => (o[p.type] = p.value, o), {});
    const hm = `${f.hour === '24' ? '00' : f.hour}:${f.minute}`, key = `${f.year}-${f.month}-${f.day} ${hm}`;
    if (s.times.includes(hm) && s.days.includes(WD[f.weekday]) && s.last !== key) { s.last = key; saveSubs(); push(s, { title: s.title, body: s.body }); }
  }
}, 30000);
