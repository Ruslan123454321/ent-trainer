// Cloudflare Worker: статика + Web Push напоминания (Durable Object + cron раз в минуту).
import { DurableObject } from 'cloudflare:workers';

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { 'content-type': 'application/json' } });
const text = (t, code = 200) => new Response(t, { status: code });

function localParts(tz, now) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).reduce((o, p) => (o[p.type] = p.value, o), {});
  const hm = `${f.hour === '24' ? '00' : f.hour}:${f.minute}`;
  return { hm, day: WD[f.weekday], key: `${f.year}-${f.month}-${f.day} ${hm}` };
}
const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

export class Hub extends DurableObject {
  async vapid() {
    let v = await this.ctx.storage.get('vapid');
    if (!v) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      v = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), priv: await crypto.subtle.exportKey('jwk', kp.privateKey) };
      await this.ctx.storage.put('vapid', v);
    }
    return v;
  }

  async jwt(aud) {
    const v = await this.vapid();
    const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const claims = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:admin@example.com' })));
    const key = await crypto.subtle.importKey('jwk', v.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`));
    return `${head}.${claims}.${b64u(sig)}`;
  }

  // push без полезной нагрузки: сервис-воркер сам показывает уведомление
  async push(rec) {
    const ep = rec.subscription.endpoint, v = await this.vapid();
    let r; try { r = await fetch(ep, { method: 'POST', headers: { Authorization: `vapid t=${await this.jwt(new URL(ep).origin)}, k=${v.pub}`, TTL: '3600', Urgency: 'high' } }); } catch { return 0; }
    if (r.status === 404 || r.status === 410) await this.ctx.storage.delete('s:' + ep);
    return r.status;
  }

  async tick() {
    const now = new Date(), all = await this.ctx.storage.list({ prefix: 's:' });
    for (const [k, s] of all) {
      let p; try { p = localParts(s.tz, now); } catch { continue; }
      if (s.times.includes(p.hm) && s.days.includes(p.day) && s.last !== p.key) {
        s.last = p.key; await this.ctx.storage.put(k, s); await this.push(s);
      }
    }
  }

  async fetch(req) {
    const url = new URL(req.url), path = url.pathname;
    if (path === '/api/vapid') return text((await this.vapid()).pub);
    if (path === '/tick') { await this.tick(); return text('ok'); }
    if (req.method !== 'POST') return text('not found', 404);
    let b; try { b = await req.json(); } catch { return text('bad', 400); }
    if (path === '/api/subscribe') {
      if (!b.subscription?.endpoint || !Array.isArray(b.times) || !Array.isArray(b.days)) return text('bad', 400);
      const rec = {
        subscription: b.subscription,
        times: b.times.filter(t => /^\d\d:\d\d$/.test(t)).slice(0, 4),
        days: b.days.map(Number).filter(d => d >= 1 && d <= 7),
        tz: validTz(b.tz) ? b.tz : 'Asia/Almaty', last: ''
      };
      await this.ctx.storage.put('s:' + b.subscription.endpoint, rec);
      return text('ok');
    }
    if (path === '/api/unsubscribe') { await this.ctx.storage.delete('s:' + b.endpoint); return text('ok'); }
    if (path === '/api/test') {
      const s = await this.ctx.storage.get('s:' + b.endpoint);
      if (!s) return text('no sub', 404);
      const st = await this.push(s);
      return text('status ' + st, st >= 200 && st < 300 ? 200 : 502);
    }
    return text('not found', 404);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return env.HUB.get(env.HUB.idFromName('main')).fetch(req);
    return env.ASSETS.fetch(req);
  },
  async scheduled(_ev, env, ctx) {
    ctx.waitUntil(env.HUB.get(env.HUB.idFromName('main')).fetch('https://hub/tick'));
  }
};
