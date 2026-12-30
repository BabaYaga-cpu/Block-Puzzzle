// Opens the real game in Chromium with a pretend game server. Nothing leaves this computer.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.GAME_DIR || path.join(__dirname, '..');
const ORIGIN = 'https://localhost';
const API = 'https://block-puzzzle.onrender.com/api';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript' };

const FINISHES = { win_wave: 400, win_domino: 600, win_bubble: 700, win_lantern: 900, win_crystal: 1000, win_bang: 1200, win_whirl: 1500, win_crown: 2500 };

/* Follows the rules in the block-puzzle-backend repository that matter to the game:
   repeat keys pay once, refresh tokens work once, 400/403/404/409 are final. */
class Server {
  constructor() {
    this.up = true; this.delay = 0; this.log = []; this.keys = new Set();
    this.refresh = null; this.access = null; this.serial = 0; this.reject = {}; this.purchases = {};
    this.bonusClaimed = false;
    this.save = { coins: 0, currentLevel: 1, gauntletBest: 0, noAds: false, levelResults: {},
      owned: ['blocks_default', 'bg_default', 'orbs_cosmic'],
      equipped: { blocks: 'blocks_default', bg: 'bg_default', orbs: 'orbs_cosmic' },
      items: { hammer: 0, bomb: 0, shuffle: 0, rotate: 0 }, chests: {} };
  }
  count(p) { return this.log.filter(r => r.path === p).length; }
  pair() {
    this.access = 'a' + ++this.serial; this.refresh = 'r' + this.serial;
    return { accessToken: this.access, refreshToken: this.refresh, playerId: 'player-1' };
  }
  pay(key, amount) {
    if (!this.keys.has(key)) { this.keys.add(key); this.save.coins += amount; return amount; }
    return 0;
  }
  handle(p, method, body, token) {
    this.log.push({ path: p, method, body });
    const s = this.save, ok = v => [200, v];
    if (p === '/auth/guest') return ok(this.pair());
    if (p === '/auth/refresh') return body.refreshToken === this.refresh ? ok(this.pair()) : [401, {}];
    if (p === '/auth/external') return ok({ accessToken: 'other', refreshToken: 'other-refresh', playerId: 'player-2' });
    if (token === 'other' && p === '/save') return ok(this.other);
    if (token === 'other' && p === '/auth/device') {   // from here on this phone is the other player
      this.deviceKey = body.deviceKey; this.oldSave = s; this.save = this.other; this.other = null;
      this.google = true; this.refresh = 'other-refresh'; return [204];
    }
    if (token !== this.access) return [401, {}];
    if (this.reject[p]) return [this.reject[p], { error: 'rejected' }];
    if (p === '/auth/link') {
      if (this.other) return [409, { error: 'identity_in_use' }];
      this.google = true; return [204];
    }
    if (p === '/auth/device') { this.deviceKey = body.deviceKey; return [204]; }
    if (p === '/save') return ok({ ...s, linked: this.google ? ['google'] : [] });
    if (p === '/save/client-blob') return [204];
    if (p === '/save/equip') {
      if (body.kind === 'win' && this.old) return [400, {}];
      if (!s.owned.includes(body.id) && body.id !== 'win_jump') return [409, {}];
      s.equipped[body.kind] = body.id; return [204];
    }
    if (p === '/referrals/me') return ok({ code: 'ABC234', referred: false, invited: 0, milestones: 0 });
    if (p.startsWith('/leaderboards/')) return ok({ top: [], myRank: null });
    if (p === '/purchases/verify') {
      const fresh = !this.purchases[body.receipt];
      this.purchases[body.receipt] = true;
      if (fresh && body.productId === 'coins_small') s.coins += 500;
      if (body.productId === 'no_ads') s.noAds = true;
      return ok({ status: fresh ? 'granted' : 'duplicate', save: s });
    }
    const paid = (key, n, note) => { const granted = this.pay(key, n); return ok({ coins: s.coins, granted, note }); };
    switch (p) {
      case '/economy/daily-bonus':
        if (this.bonusClaimed) return ok({ coins: s.coins, granted: 0, note: 'already_claimed' });
        this.bonusClaimed = true; return paid('daily', 50, 'streak:1');
      case '/economy/run-earnings': return paid(body.idemKey, Math.min(400, body.coins));
      case '/economy/level-complete': {
        if (body.level > s.currentLevel) return [409, { error: 'level_locked' }];
        const first = !s.levelResults[body.level];
        s.levelResults[body.level] = { stars: body.stars, highScore: body.score };
        if (body.level === s.currentLevel) s.currentLevel++;
        const base = 25 + body.level * 2;
        return paid(body.idemKey, (first ? base : Math.max(5, Math.round(base * .25))) + body.runCoins);
      }
      case '/economy/mission': {
        const slots = s.missions[body.day] = s.missions[body.day] || [];
        if (slots.includes(body.slot)) return ok({ coins: s.coins, applied: 0 });
        slots.push(body.slot);
        s.coins += [20, 30, 50][body.slot];
        return ok({ coins: s.coins, applied: [20, 30, 50][body.slot] });
      }
      case '/economy/chest':
        if (s.chests[body.zone]) return ok({ coins: s.coins, granted: 0, note: 'already_claimed' });
        s.chests[body.zone] = true; s.items.bomb++;
        return paid('chest' + body.zone, 150 + 50 * body.zone, 'powerup:' + (this.chestGift || 'bomb'));
      case '/economy/spend': {
        let cost = { blocks_candy: 450, bg_retro: 400, blocks_ukraine: 0, ...(!this.old && FINISHES) }[body.id];
        if (FINISHES[body.id] && cost && !s.owned.some(id => FINISHES[id])) cost = 0;   // an account's first one is free
        if (cost === undefined) return [404, {}];
        if (s.coins < cost) return [409, { error: 'insufficient_funds' }];
        if ((cost || FINISHES[body.id]) && !s.owned.includes(body.id)) { s.owned.push(body.id); if (FINISHES[body.id]) s.equipped.win = body.id; }   // today's server skips free skins
        return paid(body.idemKey, -cost);
      }
      case '/economy/use-item':
        if (!this.keys.has(body.idemKey)) { this.keys.add(body.idemKey); s.items[body.id] = Math.max(0, s.items[body.id] - 1); }
        return ok({ coins: s.coins, granted: 0 });
      case '/economy/gauntlet-score': s.gauntletBest = Math.max(s.gauntletBest, body.score); return ok(s.gauntletBest);
      case '/economy/classic-score': s.classicBest = Math.max(s.classicBest || 0, body.score); return ok({ best: s.classicBest });
      case '/economy/daily-run': return ok({ top: [] });
      case '/economy/migrate':
        s.currentLevel = body.currentLevel; s.levelResults = body.levelResults; s.owned = body.owned; s.items = body.items;
        return paid('migrate', body.coins, 'migrated');
    }
    return [404, {}];
  }
}

/* One phone: closing and reopening it keeps its storage, like restarting the app. */
async function phone(browser, { server = new Server(), storage = {}, init, viewport = { width: 390, height: 844 }, touch = true } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const errors = [];
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.url().startsWith(API)) {
      const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (!server.up) return route.abort();
      const token = (req.headers().authorization || '').replace('Bearer ', '');
      const [status, value] = server.handle(req.url().slice(API.length), req.method(), req.postDataJSON() || {}, token);
      const text = value === undefined ? '' : JSON.stringify(value);
      if (server.delay) await new Promise(r => setTimeout(r, server.delay));
      return route.fulfill({ status, headers: cors, contentType: 'application/json', body: text }).catch(() => {});
    }
    if (process.env.API_BASE && url.origin === new URL(process.env.API_BASE).origin) return route.continue();   // online.test.js
    if (url.origin !== ORIGIN) return route.abort();
    const file = path.join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: TYPES[path.extname(file)] || 'text/plain', body: fs.readFileSync(file) });
  });
  await context.addInitScript(values => {
    if (sessionStorage.getItem('seeded') || localStorage.getItem('seeded')) return;
    for (const [k, v] of Object.entries(values)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    if (Object.keys(values).length) localStorage.setItem('seeded', '1');
  }, storage);
  if (init) await context.addInitScript(init);
  const device = { server, errors, context, page: null };
  device.open = async ({ ready = true } = {}) => {
    if (device.page) await device.page.close();
    const page = device.page = await context.newPage();
    page.on('pageerror', e => errors.push(String(e.stack || e)));
    await page.goto(ORIGIN + '/');
    if (ready && server.up) await page.waitForFunction('NET.online && !NET.booting && !NET.queue.length');
    return page;
  };
  device.close = () => context.close();
  return device;
}

module.exports = { Server, phone, ORIGIN };
