// Run with: node --test tests/game.test.js
// Plays the real game in Chromium (needs Playwright) against a pretend server.
const test = require('node:test');
const assert = require('node:assert');
const { chromium } = require('playwright');
const { Server, phone } = require('./browser.js');
const fs = require('node:fs'), path = require('node:path');
const ROOT = process.env.GAME_DIR || path.join(__dirname, '..');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(() => browser.close());

const HELPERS = `
  var LINE3 = PIECES.find(p => p.name === 'd3h'), DOT = { name: 'dot', cells: [[0, 0]], w: 5 };
  var give = (...shapes) => { tray = [0, 1, 2].map(i => shapes[i] ? { id: ++pieceId, shape: shapes[i], color: '#35d5bf' } : null); render(); };
  var emptyBoard = () => { grid = Array.from({ length: 8 }, () => Array(8).fill(null)); iceHP = {}; gemCells = {}; crateCells = {}; specials = {}; targets = []; };
  var holesOnly = () => { emptyBoard(); for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) grid[r][c] = '#fff'; };
  var clearRow = () => { for (let c = 0; c < 7; c++) grid[7][c] = '#fff'; give(DOT, LINE3, LINE3); placePiece(tray[0], 7, 7); };
  var winLevel = () => { emptyBoard(); objectives.forEach(o => o.progress = o.target); clearRow(); finishClear(); };
`;
/* A test gets a phone, and every page error fails it. */
function play(name, options, body) {
  test(name, { concurrency: true }, async () => {
    const device = await phone(browser, options);
    const reopen = device.open;
    device.open = async o => { const page = await reopen(o); if (!o || o.helpers !== false) await page.evaluate(HELPERS); return page; };
    try { await body(device, device.server); assert.deepStrictEqual(device.errors, []); }
    finally { await device.close(); }
  });
}
const synced = page => page.waitForFunction('NET.online && !NET.booting && !NET.draining && !NET.queue.length');
const player = (over = {}) => { const s = new Server(); s.bonusClaimed = true; Object.assign(s.save, over); return s; };

// ---------- starting --------------------------------------------------------
test('opening the game waits for nothing on the internet', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(process.env.GAME_DIR || `${__dirname}/..`, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<(link|script)[^>]+(href|src)="https?:/);
});

// ---------- never stuck ----------------------------------------------------
play('tapping beside "Welcome back" does not leave an empty board', {}, async d => {
  let page = await d.open();
  await page.evaluate('startLevel(3)');
  page = await d.open();
  assert.strictEqual(await page.textContent('#end-title'), 'Welcome back!');
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.touchscreen.tap(195, 12);
  assert.ok(await page.evaluate('document.getElementById("end-scrim").classList.contains("open")'));
});

play('the phone back button closes what is on top', {}, async d => {
  const page = await d.open();
  for (const open of ['openRanks()', 'openInvite()', 'openDeletionRequest()', 'openReviewerAccess()',
    'document.getElementById("name-scrim").classList.add("open")', 'openSettings()']) {
    await page.evaluate(open);
    assert.strictEqual(await page.evaluate('handleNativeBack()'), true, open);
    assert.strictEqual(await page.locator('.scrim.open, dialog[open]').count(), 0, open);
  }
  assert.strictEqual(await page.evaluate('handleNativeBack()'), false);
});

play('relax mode opens up a board on which nothing can fit', {}, async d => {
  const page = await d.open();
  await page.evaluate('startRelax(); holesOnly(); give(LINE3); afterTurn()');
  assert.ok(await page.evaluate('trayHasMove()'));
});

play('a second chance always has a playable piece, and keeps objectives', {}, async d => {
  const page = await d.open();
  const r = await page.evaluate(`startLevel(24); busy = false; holesOnly(); iceHP['0,1'] = 2; crateCells['7,0'] = true;
    held = { id: ++pieceId, shape: LINE3, color: '#fff' }; give(LINE3); afterTurn();
    const lost = levelDone; acceptRescue(); [lost, trayHasMove(), !!grid[0][1], !!grid[7][0]]`);
  assert.deepStrictEqual(r, [true, true, true, true]);
});

play('a damaged save opens the game, from the backup when there is one', {}, async d => {
  let page = await d.open();
  await page.evaluate('P.currentLevel = 7; coins = 321; persist()');
  await page.waitForTimeout(1700);           // the backup is written a moment later
  d.server.up = false;
  await page.evaluate('localStorage.setItem(SAVE_KEY, "{broken")');
  page = await d.open({ helpers: false });   // it reloads itself once restored
  await page.waitForFunction('typeof P !== "undefined" && P.currentLevel === 7');
  await page.evaluate(`localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 5, coins: 'x', owned: 5, session: { mode: 'journey' } }))`);
  page = await d.open();
  assert.strictEqual(await page.evaluate('coins >= 0 && P.session === null && ownedSkins.size'), 4);
});

play('a wiped phone gets back the same player, not a new account', {}, async d => {
  let page = await d.open();
  await page.evaluate('P.currentLevel = 4; persist()');
  const key = await page.evaluate('localStorage.getItem("bp_device_key")');
  await page.waitForTimeout(1700);
  await page.evaluate('localStorage.clear()');
  d.server.up = false;
  page = await d.open({ helpers: false });   // it reloads itself once restored
  await page.waitForFunction('typeof P !== "undefined" && P.currentLevel === 4');
  assert.strictEqual(await page.evaluate('localStorage.getItem("bp_device_key")'), key);
});

// ---------- playing --------------------------------------------------------
play('swapping with Hold does not bring down boss stones', {}, async d => {
  const page = await d.open();
  const stones = 'grid.flat().filter(Boolean).length';
  const r = await page.evaluate(`startLevel(20, 'hard'); busy = false;
    const before = ${stones}; for (let i = 0; i < 6; i++) afterTurn(false); const held6 = ${stones};
    for (let i = 0; i < 3; i++) afterTurn(); [held6 - before, ${stones} - before]`);
  assert.deepStrictEqual(r, [0, 1]);
});

play('a piece can be dragged and dropped while a line is still clearing', { touch: false }, async d => {
  const page = await d.open();
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.evaluate('startRelax(); emptyBoard(); clearRow()');
  const at = await page.evaluate(`(() => { const a = trayEl.children[1].getBoundingClientRect(), b = cellAt(7, 1).getBoundingClientRect();
    return [a.x + a.width / 2, a.y + a.height / 2, b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await page.mouse.move(at[0], at[1]); await page.mouse.down();
  await page.mouse.move(at[2], at[3], { steps: 3 }); await page.mouse.up();
  // Row 7 was full. It must be gone, with only the new three-block piece in it.
  assert.deepStrictEqual(await page.evaluate('grid[7].map(Boolean)'), [true, true, true, false, false, false, false, false]);
  assert.strictEqual(await page.evaluate('grid.flat().filter(Boolean).length'), 3);
  assert.strictEqual(await page.evaluate('busy'), false);
});

play('a real finger can drag a piece onto the board', {}, async d => {
  const page = await d.open();
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.evaluate('startRelax(); emptyBoard(); give(LINE3, LINE3, LINE3)');
  const touch = await d.context.newCDPSession(page);
  const at = await page.evaluate('(() => { const a = trayEl.children[1].getBoundingClientRect(); return [a.x + a.width / 2, a.y + a.height / 2]; })()');
  const send = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await send('touchStart', ...at);
  for (let i = 1; i <= 8; i++) await send('touchMove', at[0], at[1] - i * 15);
  await send('touchEnd');
  assert.strictEqual(await page.evaluate('grid.flat().filter(Boolean).length'), 3);
  assert.strictEqual(await page.evaluate('drag'), null);
});

const oldTouch = { lift: 3, offX: 0.75, multX: 2, multY: 1.5 };
play('a dragged piece is straight above the finger and moves the same amount both ways', { storage: { blockpuzzle_save: { version: 5, touch: oldTouch } } }, async d => {
  const page = await d.open();
  await page.evaluate(`startRelax(); emptyBoard(); give({ name: 'wide', cells: [[0, 0], [0, 1], [0, 2], [0, 3]] }, LINE3, LINE3);
    var at = (x, y, type) => { const e = { pointerType: 'touch', clientX: x, clientY: y, pointerId: 1, preventDefault() {} }; type ? startDrag(e, tray[0], trayEl.children[0].firstChild) : updateDragPosition(e); return drag.floatEl.style.transform.match(/-?[\\d.]+(?=px)/g).map(Number); }`);
  const [x0, y0] = await page.evaluate('at(200, 700, true)');
  const [cell, width] = await page.evaluate('[drag.cs, drag.floatEl.offsetWidth]');
  assert.ok(Math.abs(x0 + width / 2 - 200) < 1, 'middle above the finger');
  assert.ok(Math.abs(y0 + cell / 2 + 2.5 * cell - 700) < 1, 'two and a half cells up');
  const [x1, y1] = await page.evaluate('at(220, 660)');
  assert.deepStrictEqual([x1 - x0, y1 - y0].map(Math.round), [28, -56]);
  await page.evaluate('cancelDrag()');
});

play('touch controls a player set themselves stay as they are', { storage: { blockpuzzle_save: { version: 5, touch: { ...oldTouch, lift: 4 } } } }, async d => {
  const page = await d.open();
  assert.deepStrictEqual(await page.evaluate('[TOUCH_LIFT, TOUCH_OFFSET_X, TOUCH_MULT_X, TOUCH_MULT_Y]'), [4, 0.75, 2, 1.5]);
  await page.evaluate("document.getElementById('settings-reset').click()");
  assert.deepStrictEqual(await page.evaluate('[TOUCH_LIFT, TOUCH_OFFSET_X, TOUCH_MULT_X, TOUCH_MULT_Y, document.getElementById("xmult-value").textContent]'), [2.5, 0, 1.4, 1.4, '1.4']);
});

play('the phone gives one pulse on a drop and a fading series on a clear, and none while dragging', { init: 'window.felt = []; window.GridShiftTouch = { vibrate: p => felt.push(JSON.parse(p)) }' }, async d => {
  const page = await d.open();
  await page.evaluate(`startRelax(); emptyBoard(); give(LINE3, LINE3, LINE3); felt.length = 0;
    var ev = (x, y) => ({ pointerType: 'touch', clientX: x, clientY: y, pointerId: 1, preventDefault() {} });
    startDrag(ev(200, 700), tray[0], trayEl.children[0].firstChild);
    for (let y = 690; y > 400; y -= 10) updateDragPosition(ev(200, y)); cancelDrag()`);
  assert.deepStrictEqual(await page.evaluate('felt'), [[[12, 10]]]);
  await page.evaluate('felt.length = 0; placePiece(tray[0], 0, 0)');
  assert.deepStrictEqual(await page.evaluate('felt'), [[[24, 60]]]);
  await page.evaluate('felt.length = 0; emptyBoard(); clearRow(); finishClear()');
  const strengths = (await page.evaluate('felt.at(-1)')).map(pulse => pulse[1]);
  assert.ok(strengths.length > 1 && strengths.every((n, i) => !i || n <= strengths[i - 1]), String(strengths));
  await page.evaluate('P.settings.haptics = false; felt.length = 0; placePiece(tray.find(Boolean), 6, 0)');
  assert.deepStrictEqual(await page.evaluate('felt'), []);
});

play('each mode keeps its own paused game', {}, async d => {
  let page = await d.open();
  await page.evaluate(`startGauntlet(); levelScore = 777; saveSnapshot(); openMap();
    startLevel(3); busy = false; movesLeft = 11; saveSnapshot(); openMap();
    startRelax(); openMap(); startDailyChallenge(); openMap()`);
  page = await d.open();
  await page.evaluate('document.getElementById("end-scrim").classList.remove("open"); openMap()');
  assert.strictEqual((await page.textContent('#journey-play')).split(' ')[0], 'Resume');
  await page.evaluate('startGauntlet()');
  assert.deepStrictEqual(await page.evaluate('[mode, levelScore]'), ['gauntlet', 777]);
  await page.evaluate('openMap(); showLevelIntro(3); document.getElementById("intro-play").click()');
  assert.deepStrictEqual(await page.evaluate('[mode, level.id, movesLeft]'), ['journey', 3, 11]);
});

play('leaving during a clear does not change the next game', {}, async d => {
  const page = await d.open();
  await page.evaluate('startRelax(); emptyBoard(); clearRow(); openMap(); startLevel(24)');
  const before = await page.evaluate('JSON.stringify(grid)');
  await page.waitForTimeout(1500);
  assert.strictEqual(await page.evaluate('JSON.stringify(grid)'), before);
});

play('the daily board follows the UTC day, like its leaderboard', {}, async d => {
  const page = await d.open();
  const r = await page.evaluate(`startDailyChallenge(); const today = level.seed; level.seed = today - 1; winLevel();
    [today === Number(new Date().toISOString().slice(0, 10).replaceAll('-', '')), NET.queue.some(q => q.path === 'daily-run')]`);
  assert.deepStrictEqual(r, [true, false]);
});

// ---------- coins and progress ----------------------------------------------
play('coins earned in Relax survive a sync and closing the app', { server: player({ coins: 100, currentLevel: 2 }) }, async (d, server) => {
  let page = await d.open();
  await page.evaluate('startRelax(); awardCoins(60); netResync()');
  await synced(page);
  assert.strictEqual(await page.evaluate('coins'), 160);
  page = await d.open();
  assert.strictEqual(await page.evaluate('coins'), 160);
  await page.evaluate('startRelax(); awardCoins(60)');
  await synced(page);
  assert.strictEqual(server.save.coins, 220);
});

play('coins earned in a lost level are kept', { server: player({ coins: 100, currentLevel: 9 }) }, async (d, server) => {
  const page = await d.open();
  await page.evaluate('startLevel(9); awardCoins(75); movesLeft = 0; afterTurn()');
  await synced(page);
  assert.strictEqual(server.save.coins, 175);
});

play('a win is paid once, and the balance matches the server', { server: player({ coins: 100, currentLevel: 3 }) }, async (d, server) => {
  const page = await d.open();
  await page.evaluate('startLevel(3); busy = false; winLevel()');
  await synced(page);
  assert.strictEqual(server.save.currentLevel, 4);
  assert.strictEqual(await page.evaluate('coins'), server.save.coins);
  await page.waitForSelector('#end-scrim.open');
});

play('events reach the server in order, even with a slow connection', { server: player({ currentLevel: 3 }) }, async (d, server) => {
  server.delay = 60;
  const page = await d.open();
  await page.evaluate('for (const n of [3, 4, 5]) { startLevel(n); busy = false; winLevel(); }');
  await synced(page);
  assert.strictEqual(server.save.currentLevel, 6);
  assert.deepStrictEqual(await page.evaluate('[P.currentLevel, coins]'), [6, server.save.coins]);
});

play('a level won while the save is loading is not rolled back', { server: player({ currentLevel: 3 }) }, async (d, server) => {
  server.delay = 400;
  const page = await d.open({ ready: false });
  await page.waitForFunction('NET.online');
  await page.evaluate('P.currentLevel = 3; startLevel(3); busy = false; winLevel()');
  await synced(page);
  assert.deepStrictEqual([await page.evaluate('P.currentLevel'), server.save.currentLevel], [4, 4]);
});

play('playing offline syncs later without losing or repeating anything', { server: player({ coins: 100, currentLevel: 3 }) }, async (d, server) => {
  let page = await d.open();
  server.up = false;
  await page.evaluate('NET.online = false; startLevel(3); busy = false; winLevel(); startGauntlet(); levelScore = 900; gauntletOver()');
  const shown = await page.evaluate('coins');
  server.up = true;
  page = await d.open();
  await synced(page);
  assert.deepStrictEqual([server.save.coins, server.save.currentLevel, server.save.gauntletBest], [shown, 4, 900]);
  assert.strictEqual(await page.evaluate('coins'), shown);
});

play('one refused event does not keep the game offline', { server: player({ coins: 40, currentLevel: 2 }) }, async (d, server) => {
  server.reject['/economy/ad-reward'] = 403;
  const page = await d.open();
  await page.evaluate('netEconomy("ad-reward", { placement: "double", level: 1, idemKey: "a" }); awardCoins(30, true)');
  await synced(page);
  await page.waitForFunction('coins === 40');   // the refused coins are taken back
});

play('requests that expire together refresh the sign-in once', { server: player() }, async (d, server) => {
  const page = await d.open();
  server.access = 'expired'; server.log = [];
  const status = await page.evaluate('Promise.all([1, 2, 3, 4].map(() => netFetch("/save").then(r => r.status)))');
  assert.deepStrictEqual(status, [200, 200, 200, 200]);
  assert.deepStrictEqual([server.count('/auth/refresh'), server.count('/auth/guest')], [1, 0]);
});

play('the daily bonus is paid once, also when the first launch is offline', { server: new Server() }, async (d, server) => {
  server.up = false;
  let page = await d.open();
  await page.waitForFunction('coins === 50');
  server.up = true;
  page = await d.open();
  await synced(page);
  assert.deepStrictEqual([await page.evaluate('coins'), server.save.coins], [50, 50]);
});

play('an app left open past midnight still gets the bonus', { server: new Server() }, async (d, server) => {
  const page = await d.open();
  await page.waitForFunction('coins === 50');
  server.bonusClaimed = false; server.keys.delete('daily');
  await page.evaluate('P.daily.serverDay--; netResume()');
  await page.waitForFunction('coins === 100');
});

// ---------- shop, chests, boosts, purchases --------------------------------------
play('a bought skin is still worn after a restart', { server: player({ coins: 500, currentLevel: 2 }) }, async (d, server) => {
  let page = await d.open();
  await page.evaluate('buySkin("blocks_candy")');
  await synced(page);
  page = await d.open();
  assert.deepStrictEqual(await page.evaluate('[equipped.blocks, coins]'), ['blocks_candy', 50]);
  assert.strictEqual(server.save.equipped.blocks, 'blocks_candy');
});

play('coins just earned can be spent', { server: player({ coins: 400, currentLevel: 2 }) }, async (d, server) => {
  const page = await d.open();
  await page.evaluate('startRelax(); awardCoins(60); buySkin("blocks_candy")');
  await synced(page);
  assert.ok(server.save.owned.includes('blocks_candy'));
  assert.deepStrictEqual([await page.evaluate('coins'), server.save.coins], [10, 10]);
});

play('a free skin stays unlocked after a restart', { server: player({ currentLevel: 2 }) }, async d => {
  let page = await d.open();
  await page.evaluate('buySkin("blocks_ukraine")');
  await synced(page);
  page = await d.open();
  assert.deepStrictEqual(await page.evaluate('[ownedSkins.has("blocks_ukraine"), equipped.blocks]'), [true, 'blocks_ukraine']);
});

const stars = Object.fromEntries([1, 2, 3, 4, 5].map(n => [n, { stars: 3, highScore: 1 }]));
play('a chest pays once and shows the power-up the server gave', { server: player({ coins: 10, currentLevel: 6, levelResults: stars }) }, async (d, server) => {
  const page = await d.open();
  await page.evaluate('openMap(); document.querySelector(".map-chest.ready").click()');
  await page.waitForSelector('#end-scrim.open');
  assert.match(await page.textContent('#end-body'), /Bomb/);
  await page.evaluate('netReportEarnings()');
  await synced(page);
  assert.deepStrictEqual([server.save.coins, await page.evaluate('coins')], [160, 160]);
});

play('a used boost does not come back', { server: player({ currentLevel: 2, items: { hammer: 2, bomb: 0, shuffle: 0, rotate: 0 } }) }, async d => {
  let page = await d.open();
  await page.evaluate('startRelax(); grid[0][0] = "#fff"; applyHammer(0, 0)');
  await synced(page);
  page = await d.open();
  assert.strictEqual(await page.evaluate('P.items.hammer'), 1);
});

const fakeStore = () => {
  const tx = { state: 'approved', purchaseId: 'token-1', products: [{ id: 'coins_small' }], platform: 'gp' };
  let approved;
  window.finished = 0;
  window.CdvPurchase = {
    Platform: { GOOGLE_PLAY: 'gp' }, ProductType: {}, ErrorCode: {}, TransactionState: { APPROVED: 'approved' },
    store: {
      register() {}, error() {}, get() {},
      localReceipts: [{ platform: 'gp', transactions: [tx] }],
      when: () => ({ approved: f => { approved = f; }, pending() {}, productUpdated() {}, receiptUpdated() {}, finished() {} }),
      getAdapter: () => ({ finish: async t => { window.finished++; t.state = 'finished'; } }),
      initialize: async () => { approved(tx); return []; },
    },
  };
};
play('a purchase the store reports before the server answers is delivered', { server: player({ currentLevel: 2 }), init: fakeStore }, async (d, server) => {
  server.delay = 500;
  const page = await d.open();
  await page.waitForFunction('window.finished === 1');
  await page.waitForFunction('coins === 500');
  assert.strictEqual(server.save.coins, 500);
});

// ---------- Classic, combos and fair deals ------------------------------------
play('a combo survives two placements without a clear, and ends on the third', {}, async d => {
  const page = await d.open();
  const r = await page.evaluate(`startClassic(); const seen = [];
    const miss = () => { emptyBoard(); give(LINE3, LINE3, LINE3); placePiece(tray[0], 0, 0); seen.push(combo); };
    const hit = () => { emptyBoard(); clearRow(); finishClear(); seen.push(combo); };
    hit(); hit(); miss(); miss(); hit(); miss(); miss(); miss(); hit(); seen`);
  assert.deepStrictEqual(r, [1, 2, 2, 2, 3, 3, 3, 0, 1]);
});

play('a longer combo raises the score, not the coins', { server: player({ currentLevel: 5 }) }, async d => {
  const page = await d.open();
  const r = await page.evaluate(`startLevel(3); busy = false; const run = kept => { emptyBoard(); streak = 0; combo = kept; comboChances = 1;
    grid[0][0] = '#fff'; const c = coins, s = levelScore; clearRow(); return [coins - c, levelScore - s]; }; const a = run(0); finishClear(); const b = run(4); [a, b]`);
  assert.strictEqual(r[0][0], r[1][0]);
  assert.ok(r[1][1] > r[0][1]);
});

play('Classic scores blocks, lines and combos, and keeps the best score', {}, async d => {
  let page = await d.open();
  const r = await page.evaluate(`startClassic(); const seen = []; grid[0][0] = '#fff'; clearRow(); seen.push(levelScore); finishClear();
    grid[0][0] = '#fff'; clearRow(); seen.push(levelScore); finishClear();
    for (let c = 0; c < 8; c++) if (c !== 3) grid[6][c] = grid[7][c] = '#fff';
    give({ name: 'two', cells: [[0, 0], [1, 0]], w: 5 }, LINE3); placePiece(tray[0], 6, 3); seen.push(levelScore); finishClear(); seen`);
  assert.deepStrictEqual(r, [11, 32, 94]);          // 1+10, 1+10x2, 2+20x3
  assert.strictEqual(await page.textContent('#classic-score'), '94');
  await page.evaluate('saveSnapshot(); openMap()');
  assert.match(await page.textContent('#map-classic'), /Resume/);
  page = await d.open();
  await page.evaluate('document.getElementById("end-scrim").classList.remove("open"); startClassic()');
  assert.deepStrictEqual(await page.evaluate('[mode, levelScore, combo]'), ['classic', 94, 3]);
  await page.evaluate('holesOnly(); give(LINE3); afterTurn()');
  await page.waitForSelector('#end-scrim.open');
  assert.match(await page.textContent('#end-body'), /94/);
  assert.deepStrictEqual(await page.evaluate('[P.classicBest, findSession("classic")]'), [94, null]);
  page = await d.open();
  assert.strictEqual(await page.evaluate('P.classicBest'), 94);
});

play('Classic has no Hold, Rotate, boosts or Surge, and other modes keep them', {}, async d => {
  const page = await d.open();
  const shown = () => page.evaluate('["hold", "pu-bar", "surge-bar"].map(id => getComputedStyle(document.getElementById(id)).display !== "none")');
  await page.evaluate('startClassic(); surgeCharge = SURGE_REQ; give(LINE3, LINE3); placePiece(tray[0], 0, 0)');
  assert.strictEqual(await page.evaluate('grid.flat().filter(Boolean).length'), 3);
  assert.deepStrictEqual(await shown(), [false, false, false]);
  await page.evaluate('openMap(); startRelax()');
  assert.deepStrictEqual(await shown(), [true, true, true]);
});

play('every deal can be placed completely, on empty and on crowded boards', {}, async d => {
  const page = await d.open();
  const r = await page.evaluate(`(() => {
    // plain search on the real rules, independent of the game's own check
    const solve = list => !list.length || list.some((piece, k) => {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (canPlace(piece.shape, r, c)) {
        const before = grid.map(row => row.slice());
        piece.shape.cells.forEach(([y, x]) => grid[r + y][c + x] = '#fff');
        const rows = grid.map(row => row.every(Boolean)), cols = grid[0].map((_, x) => grid.every(row => row[x]));
        grid = grid.map((row, y) => row.map((cell, x) => rows[y] || cols[x] ? null : cell));
        const done = solve(list.filter((_, i) => i !== k));
        grid = before;
        if (done) return true;
      }
      return false;
    });
    startClassic(); openingTraysLeft = 0; let bad = 0, fallback = 0, slowest = 0;
    for (let n = 0; n < 120; n++) {
      emptyBoard(); onboardingLeft = n % 2 ? 15 : 0;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (Math.random() < (n % 6) / 10) grid[r][c] = '#fff';
      const t = performance.now(), hand = fairTray(); slowest = Math.max(slowest, performance.now() - t);
      if (!hand) fallback++; else if (!solve(hand)) bad++;
    }
    return { bad, fallback, slowest };
  })()`);
  console.log('deals', JSON.stringify(r));
  assert.strictEqual(r.bad, 0);
  assert.ok(r.fallback < 30);
});

play('every shape is dealt in all of its orientations', {}, async d => {
  const page = await d.open();
  assert.deepStrictEqual(await page.evaluate(`(() => {
    const key = shape => shape.cells.map(String).sort().join(' '), known = new Set(PIECES.map(key)), missing = [];
    if (known.size !== PIECES.length) missing.push('duplicate');
    for (const shape of PIECES) for (let turn = 0, s = shape; turn < 3; turn++) { s = rotateShape(s, 'cw'); if (!known.has(key(s))) missing.push(shape.name); }
    return missing; })()`), []);
});

// ---------- colours, Classic leaderboard, account -------------------------------
play('blocks are colourful by default, and Paper & Ink stays a choice', { storage: { blockpuzzle_save: { version: 5, coins: 5, settings: { sound: true, haptics: true, minimalist: true, designVersion: 1 } } } }, async d => {
  let page = await d.open();
  assert.strictEqual(await page.evaluate('document.body.classList.contains("minimalist")'), false);
  const same = await page.evaluate('startRelax(); let same = 0; for (let i = 0; i < 200; i++) { dealTray(); if (new Set(tray.map(p => p.color)).size < 3) same++; } same');
  assert.strictEqual(same, 0);
  await page.evaluate('document.getElementById("set-minimalist").click()');
  page = await d.open();
  assert.strictEqual(await page.evaluate('document.body.classList.contains("minimalist")'), true);
});

play('Classic scores reach the leaderboard, also ones made offline', { server: player({ classicBest: 200 }) }, async (d, server) => {
  let page = await d.open();
  assert.strictEqual(await page.evaluate('P.classicBest'), 200);
  await page.evaluate('startClassic(); levelScore = 300; classicOver()');
  await page.waitForTimeout(300);
  assert.strictEqual(server.save.classicBest, 300);
  server.up = false;
  await page.evaluate('NET.online = false; startClassic(); levelScore = 450; classicOver()');
  server.up = true;
  page = await d.open();
  await page.waitForTimeout(300);
  assert.strictEqual(server.save.classicBest, 450);
});

const googlePhone = () => {
  window.Capacitor = { Plugins: { GoogleSignIn: { signIn: async () => { if (window.cancel) throw { code: 'CANCELLED' }; return { idToken: 'token' }; } } } };
  let config;
  Object.defineProperty(window, 'GRIDSHIFT_CONFIG', { get: () => config, set: v => { config = { ...v, googleClientId: 'test-client' }; } });
};
play('the Google button stays hidden until it is set up', {}, async d => {
  const page = await d.open();
  await page.evaluate('openSettings()');
  assert.strictEqual(await page.isVisible('#set-account-row'), false);
});

play('signing in with Google keeps the game on this phone', { server: player({ coins: 70, currentLevel: 4 }), init: googlePhone }, async (d, server) => {
  const page = await d.open();
  await page.evaluate('window.cancel = true; openSettings()');
  await page.click('#account-google');
  assert.strictEqual(server.count('/auth/link'), 0);
  await page.evaluate('window.cancel = false');
  await page.click('#account-google');
  await page.waitForFunction('document.getElementById("account-google").hidden');
  assert.deepStrictEqual([server.google, await page.evaluate('[P.currentLevel, coins]')], [true, [4, 70]]);
});

play('switching to an older Google game replaces this one, and nothing leaks across', { server: player({ coins: 70, currentLevel: 4 }), init: googlePhone }, async (d, server) => {
  server.other = { ...new Server().save, coins: 900, currentLevel: 30, gauntletBest: 5000, classicBest: 800 };
  let page = await d.open();
  const before = await page.evaluate('P.classicBest = 9999; localStorage.getItem("bp_device_key")');
  await page.evaluate('openSettings()');
  await page.click('#account-google');
  await page.waitForSelector('#account-dialog[open]');
  assert.match(await page.textContent('#account-dialog'), /Level 30.*900 coins.*Level 4.*70 coins/);
  await page.click('#account-keep');
  assert.strictEqual(await page.evaluate('P.currentLevel'), 4);
  await page.evaluate('startRelax(); awardCoins(25); openMap(); openSettings()');
  await page.click('#account-google');
  await page.click('#account-switch');
  await page.waitForFunction('typeof P !== "undefined" && P.currentLevel === 30 && NET.online && !NET.booting');
  assert.deepStrictEqual(await page.evaluate('[coins, P.classicBest, P.gauntletBest, P.session]'), [900, 800, 5000, null]);
  assert.strictEqual(server.oldSave.coins, 95);
  const key = await page.evaluate('localStorage.getItem("bp_device_key")');
  assert.ok(key !== before && key === server.deviceKey);
  page = await d.open();
  assert.strictEqual(await page.evaluate('coins'), 900);
});

// ---------- menus -----------------------------------------------------------
play('Start over asks twice, and a Classic score still counts', {}, async d => {
  const page = await d.open();
  await page.evaluate('startClassic(); levelScore = 500; saveSnapshot(); openSettings()');
  await page.click('#focus-restart');
  await page.click('#restart-no');
  assert.deepStrictEqual(await page.evaluate('[levelScore, document.getElementById("settings-scrim").classList.contains("open")]'), [500, false]);
  await page.evaluate('openSettings()');
  await page.click('#focus-restart');
  await page.click('#restart-yes');
  assert.deepStrictEqual(await page.evaluate('[mode, levelScore, P.classicBest, P.session.levelScore]'), ['classic', 0, 500, 0]);
  await page.evaluate('startLevel(24); busy = false; movesLeft = 5; restartGame()');
  assert.deepStrictEqual(await page.evaluate('[level.id, movesLeft === level.moveLimit]'), [24, true]);
  await page.evaluate('openMap(); openSettings()');
  assert.strictEqual(await page.isVisible('#focus-restart'), false);
});

play('the menu in a game is short, and Settings is one tap further', {}, async d => {
  const page = await d.open();
  await page.evaluate('startLevel(24)');
  await page.click('#focus-pause');
  const shown = () => page.evaluate(`[document.getElementById('settings-title').textContent, ...['focus-resume', 'focus-home', 'focus-settings', 'focus-restart', 'restart-yes', 'set-music'].map(id => document.getElementById(id).offsetParent !== null)]`);
  assert.deepStrictEqual(await shown(), ['Menu', true, true, true, true, false, false]);
  await page.click('#focus-settings');
  assert.deepStrictEqual(await shown(), ['Settings', false, false, false, false, false, true]);
  await page.evaluate('document.querySelector("[data-close=settings-scrim]").click(); openSettings()');
  assert.strictEqual((await shown())[0], 'Menu');
  await page.evaluate('openMap(); openSettings()');
  assert.deepStrictEqual(await shown(), ['Settings', false, false, false, false, false, true]);
});

play("a level's results stand in front of its own zone, and other results do not", { server: player({ currentLevel: 60 }) }, async d => {
  const page = await d.open();
  const zone = () => page.evaluate(`[document.querySelector('.res-zone-name')?.textContent, !!document.querySelector('#end-scrim .res-zone svg')]`);
  for (const [n, name] of [[27, 'Cinder Falls'], [37, 'Autumn Ruins'], [57, 'Crystal Gate']]) {
    await page.evaluate(`startLevel(${n}); showLevelEnd(true, { stars: 2, reward: 5, firstClear: true, best: 0 })`);
    assert.deepStrictEqual(await zone(), [name, true]);
  }
  await page.evaluate('showRescueOffer("No moves left", .9)');
  assert.deepStrictEqual(await zone(), ['Crystal Gate', true]);
  await page.evaluate('startDailyChallenge(); showLevelEnd(true, { stars: 2, reward: 5, firstClear: true, best: 0 })');
  assert.deepStrictEqual(await zone(), [null, false].map(x => x ?? undefined));
});

play('the name question waits for the map instead of covering the results', { server: player({ currentLevel: 3 }) }, async d => {
  const page = await d.open();
  await page.evaluate('P.name = ""; P.totals.levelsWon = 5; startLevel(3); busy = false; winLevel()');
  await page.waitForSelector('#end-scrim.open');
  await page.waitForTimeout(700);
  assert.strictEqual(await page.locator('.scrim.open').count(), 1);
  await page.evaluate('document.getElementById("end-scrim").classList.remove("open"); openMap()');
  await page.waitForSelector('#finish-scrim.open');        // the free level finish comes first
  await page.click('#finish-scrim .close');
  await page.waitForSelector('#name-scrim.open');
});

// ---------- level finishes ---------------------------------------------------
const results = { 1: { stars: 3, highScore: 10 }, 2: { stars: 2, highScore: 10 } };
play('everyone picks one level finish for free, and pays for the next', { server: player({ currentLevel: 3, coins: 500, levelResults: results }) }, async (d, server) => {
  let page = await d.open();
  await page.waitForSelector('#finish-scrim.open');
  await page.click('.finish-pick[data-id=win_crown]');
  assert.match(await page.textContent('#finish-go'), /Get Gold crown for free/);
  await page.click('#finish-go');
  await synced(page);
  assert.deepStrictEqual([server.save.owned.at(-1), server.save.equipped.win, server.save.coins], ['win_crown', 'win_crown', 500]);
  // the next one costs coins, and one that is too dear cannot be bought
  await page.evaluate('document.getElementById("map-shop").click()');
  await page.click('.shx-subtab[data-sub=win]');
  const labels = await page.evaluate("[...document.querySelectorAll('#shop-carousel .shx-btn')].map(b => b.textContent.trim() + (b.disabled ? ' (off)' : ''))");
  assert.deepStrictEqual(labels, ['Use', '400', '600 (off)', '700 (off)', '900 (off)', '1,000 (off)', '1,200 (off)', '1,500 (off)', 'In use (off)']);
  await page.click('#shop-carousel .shx-card:nth-child(2) .skin-preview-action');
  await page.click('#finish-go');
  await synced(page);
  assert.deepStrictEqual([server.save.owned.at(-1), server.save.coins, await page.evaluate('coins')], ['win_wave', 100, 100]);
  page = await d.open();
  await synced(page);
  await page.waitForTimeout(900);
  assert.deepStrictEqual(await page.evaluate("[equipped.win, coins, document.querySelectorAll('.scrim.open').length]"), ['win_wave', 100, 0]);
});

play('a level finish is never called free unless the server agrees', { server: player({ currentLevel: 3, coins: 3000, levelResults: results }) }, async (d, server) => {
  server.up = false;
  let page = await d.open();
  await page.evaluate("P.levelResults = " + JSON.stringify(results) + "; persist(); openMap(); shopSub = 'win'; document.getElementById('map-shop').click()");
  await page.waitForTimeout(800);
  assert.deepStrictEqual(await page.evaluate("[...new Set([...document.querySelectorAll('#shop-carousel .shx-btn')].slice(1).map(b => b.textContent + b.disabled))]"), ['Free when onlinetrue']);
  await page.evaluate("buySkin('win_wave')");
  assert.strictEqual(await page.evaluate("ownedSkins.has('win_wave')"), false);
  assert.strictEqual(await page.locator('#finish-scrim.open').count(), 0);
  // another phone of this player took the free one just now, so the server wants coins it does not have
  server.up = true; server.save.coins = 10;
  page = await d.open();
  await page.waitForSelector('#finish-scrim.open');
  server.save.owned.push('win_bang');
  await page.click('.finish-pick[data-id=win_crown]');
  await page.click('#finish-go');
  await page.waitForFunction("ownedSkins.has('win_bang')");
  assert.deepStrictEqual(await page.evaluate("[ownedSkins.has('win_crown'), coins]"), [false, 10]);
});

play('closing the free choice keeps the first finish free in the shop, without asking again', { server: player({ currentLevel: 3, coins: 50, levelResults: results }) }, async (d, server) => {
  let page = await d.open();
  await page.waitForSelector('#finish-scrim.open');
  await page.click('#finish-scrim .close');
  page = await d.open();
  await synced(page);
  await page.waitForTimeout(900);
  assert.strictEqual(await page.locator('#finish-scrim.open').count(), 0);
  await page.evaluate("document.querySelectorAll('.scrim.open').forEach(el => el.classList.remove('open'))");   // the name question
  await page.click('#map-shop');
  await page.click('.shx-subtab[data-sub=win]');
  assert.deepStrictEqual(await page.evaluate("[...new Set([...document.querySelectorAll('#shop-carousel .shx-btn')].slice(1).map(b => b.textContent + b.disabled))]"), ['Freefalse']);
  await page.click('#shop-carousel .shx-card:last-child .shx-btn');
  await synced(page);
  assert.deepStrictEqual([server.save.owned.at(-1), server.save.equipped.win, server.save.coins, await page.evaluate('coins')], ['win_crown', 'win_crown', 50, 50]);
  assert.strictEqual(await page.textContent('#shop-carousel .shx-card:nth-child(2) .shx-btn'), ' 400');
});

play('a finish that an older server does not sell yet is kept, and sent again later', { server: player({ currentLevel: 3, coins: 1000, levelResults: results }) }, async (d, server) => {
  server.old = true;
  let page = await d.open();
  await page.waitForSelector('#finish-scrim.open');
  await page.click('#finish-go');
  await synced(page);
  await page.evaluate("buySkin('win_wave')");
  await synced(page);
  assert.strictEqual(server.save.coins, 1000);
  page = await d.open();
  await synced(page);
  assert.deepStrictEqual(await page.evaluate("[ownedSkins.has('win_lantern'), ownedSkins.has('win_wave'), equipped.win, coins]"), [true, true, 'win_wave', 600]);
  server.old = false;
  page = await d.open();
  await synced(page);
  assert.deepStrictEqual(await page.evaluate("[equipped.win, coins, Object.keys(P.unknownBuys).length]"), ['win_wave', 600, 0]);
  assert.deepStrictEqual([server.save.owned.slice(-2), server.save.coins], [['win_lantern', 'win_wave'], 600]);
});

play('every level finish plays, then the results show, and the next level starts clean', { server: player({ currentLevel: 9 }) }, async d => {
  const page = await d.open();
  for (const ink of [false, true]) for (const id of await page.evaluate("SKINS.win.map(s => s.id)")) {
    await page.evaluate(`P.settings.minimalist = ${ink}; applyMinimalistStyle(); equipped.win = '${id}'; startLevel(8); emptyBoard(); grid[7][0] = grid[7][1] = '#5ca9ff'; grid[6][6] = STONE_COLOR; render(); levelWin()`);
    await page.waitForTimeout(200);
    const seen = await page.evaluate(`(() => { const b = burst.live.find(b => b.finish); const data = burst.g.getImageData(0, 0, burst.canvas.width, burst.canvas.height).data;
      return [b.finish, document.querySelectorAll('.cell.filled').length, data.some(v => v), b.board.blocks.length >= ${id === 'win_jump' ? 3 : 30}]; })()`);
    assert.deepStrictEqual(seen, [id, 0, true, true]);
    // anything but these is redrawn in every frame, which halved the frame rate on a phone
    const costly = await page.evaluate(`document.getAnimations().flatMap(a => a.effect.getKeyframes().flatMap(k => Object.keys(k)).filter(k => /shadow|filter|width|height|background/i.test(k)))`);
    assert.deepStrictEqual(costly, []);
    await page.waitForSelector('#end-scrim.open');
    const stays = await page.evaluate(`!!FINISHES['${id}'].stays`);
    assert.strictEqual(await page.locator('.cell.filled').count(), stays ? 3 : 0, id);
    await page.evaluate("document.getElementById('end-scrim').classList.remove('open')");
  }
  // leaving in the middle takes the picture away with it
  await page.evaluate("startLevel(8); levelWin(); startLevel(3)");
  assert.strictEqual(await page.evaluate("burst.live.filter(b => b.finish).length"), 0);
  assert.ok(await page.evaluate("document.querySelectorAll('.cell.filled').length === grid.flat().filter(Boolean).length"));
});

play('a new player is shown one drag, until they touch the screen', {}, async d => {
  const page = await d.open();
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.evaluate('startLevel(1)');
  await page.waitForSelector('.coach');
  await page.touchscreen.tap(200, 300);
  assert.strictEqual(await page.locator('.coach').count(), 0);
  await page.evaluate('P.totals.linesCleared = 3; startLevel(1)');
  await page.waitForTimeout(900);
  assert.strictEqual(await page.locator('.coach').count(), 0);
});

play('a full-screen ad does not take away the 2x coins button', {}, async d => {
  const page = await d.open();
  await page.evaluate(`
    let showing = false;
    window.BPAdsBridge = { isReady: () => !showing, showInterstitial() { showing = window.adShown = true; }, showRewarded: async () => false };
    ADS.endsSinceInterstitial = 99; ADS.lastInterstitialAt = 0;
    startLevel(5); levelDone = true; showLevelEnd(true, { stars: 3, reward: 50, firstClear: true, best: 0 });`);
  assert.strictEqual(await page.evaluate('window.adShown'), true);
  assert.match(await page.textContent('#end-buttons'), /2× coins/);
});

play('when only Rotate or Hold can help, the game says so', {}, async d => {
  const page = await d.open();
  const state = () => page.evaluate('[document.body.classList.contains("need-rotate"), document.body.classList.contains("need-hold"), toastEl.textContent]');
  // One free column strip, three cells tall: a flat bar fits only after turning it.
  await page.evaluate(`startGauntlet();
    grid = grid.map((row, r) => row.map((_, c) => c === 0 && r < 3 ? null : COLORS[0]));
    const flat = { cells: [[0,0],[0,1],[0,2]], w: 3, h: 1, name: "flat" };
    tray = [{ id: 901, shape: flat, color: COLORS[1] }, { id: 902, shape: flat, color: COLORS[2] }, null]; held = null; render();`);
  assert.deepStrictEqual(await state(), [true, false, 'Nothing fits like this. Try Rotate']);
  await page.evaluate('grid[1][0] = COLORS[0]; tray[1] = null; render()');
  assert.deepStrictEqual((await state()).slice(0, 2), [false, true]);
  await page.evaluate('startGauntlet()');
  assert.deepStrictEqual((await state()).slice(0, 2), [false, false]);
});

play('messages during play stay clear of the title and combo', {}, async d => {
  const page = await d.open();
  for (const start of ['startClassic()', 'startRelax()', 'startGauntlet()', 'startLevel(3)']) {
    await page.evaluate(start + '; toast("Combo over at 5")');
    const [top, header] = await page.evaluate('[toastEl.getBoundingClientRect().top, document.querySelector(".board").getBoundingClientRect().bottom - 30]');
    assert.ok(top > header, start);
  }
});

play('closing the app while the last piece clears a line never loses the pieces', {}, async d => {
  let page = await d.open();
  await page.evaluate(`startClassic();
    grid = grid.map((row, r) => row.map((_, c) => r === 7 && c > 0 ? COLORS[0] : null));
    tray = [{ id: 901, shape: { cells: [[0,0]], w: 1, h: 1, name: 'dot' }, color: COLORS[1] }, null, null]; render(); saveSnapshot();
    const p = tray[0]; tray[0] = null; placePiece(p, 7, 0); persist();`);
  page = await d.open();
  await page.evaluate('startClassic()');
  assert.ok(await page.evaluate('tray.some(Boolean)'));
  // a save already broken by an older version
  await page.evaluate('P.session.tray = [null, null, null]; restoreSnapshot(P.session)');
  assert.strictEqual(await page.evaluate('tray.filter(Boolean).length'), 3);
});

play('Android: moves made just before an abrupt close are kept', { init: () => {
  // The app's own copy, kept by Playwright's window.name so it outlives the page's localStorage.
  const all = () => JSON.parse(window.name || '{}');
  const save = o => { window.name = JSON.stringify(o); };
  window.GridShiftDisk = {
    readAll: () => window.name || '{}',
    write: (k, v) => save({ ...all(), [k]: v }),
    erase: k => { const o = all(); delete o[k]; save(o); },
  };
} }, async d => {
  const page = await d.open();
  await page.evaluate('localStorage.setItem("bp_gone", "1"); startClassic(); levelScore = 322; saveSnapshot()');
  const late = await page.evaluate('JSON.stringify(localStorage)');
  await page.evaluate('levelScore = 329; awardCoins(40); saveSnapshot(); netEconomy("test", {}); localStorage.removeItem("bp_gone")');
  const coins = await page.evaluate('coins');
  // The last seconds never reached localStorage.
  await page.evaluate(`restoringBackup = true; const s = Object.getOwnPropertyNames(${late}); const old = ${late};
    const f = document.createElement('iframe'); document.body.append(f);
    for (const k of s) f.contentWindow.Storage.prototype.setItem.call(localStorage, k, old[k]);`);
  await page.reload();
  await page.waitForFunction('typeof P !== "undefined"');
  assert.deepStrictEqual(await page.evaluate('[P.session.levelScore, coins, localStorage.getItem("bp_gone")]'), [329, coins, null]);
});

// ---------- second chance, daily missions ----------------------------------------
const crowdedClassic = `
  startClassic(); P.missions && (P.missions.on = false); levelScore = 700;
  grid = grid.map((row, r) => row.map((_, c) => (r + c) % 2 ? COLORS[0] : null));
  tray = [{ id: 901, shape: { cells: [[0,0],[0,1]], w: 2, h: 1, name: 'bar' }, color: COLORS[1] }, null, null]; held = null; render(); afterTurn();`;
const fakeAds = got => `window.adsShown = 0; window.BPAdsBridge = { isReady: t => t === 'rewarded', showRewarded: async () => { adsShown++; return ${got}; } };`;

play('Classic: one second chance for an ad, keeping the score', {}, async d => {
  const page = await d.open();
  await page.evaluate(fakeAds(true) + crowdedClassic);
  await page.click('text=Second chance');
  await page.waitForFunction('!levelDone');
  assert.deepStrictEqual(await page.evaluate('[levelScore, tray.filter(Boolean).length, trayHasMove(), busy, P.session.continuesUsed]'), [700, 3, true, false, 1]);
  await page.evaluate('hideToast(); P.classicBest = 700; toast(""); addClassicScore(10)');
  assert.strictEqual(await page.evaluate('toastEl.textContent'), '');      // that best was announced already
  await page.evaluate('classicOver()');                     // over again: no second one
  await page.waitForSelector('#end-scrim.open');
  assert.doesNotMatch(await page.textContent('#end-buttons'), /Second chance/);
  await page.click('text=Play again');
  await page.evaluate('classicOver()');                     // a new game has its own
  await page.waitForSelector('text=Second chance');
});

play('Classic: no second chance without a finished ad, or without ads', {}, async d => {
  const page = await d.open();
  await page.evaluate(fakeAds(false) + crowdedClassic);
  await page.click('text=Second chance');
  await page.waitForFunction('adsShown === 1');
  assert.strictEqual(await page.evaluate('levelDone'), true);
  await page.click('text=Play again');
  await page.evaluate('window.BPAdsBridge = null; classicOver()');
  await page.waitForSelector('#end-scrim.open');
  assert.doesNotMatch(await page.textContent('#end-buttons'), /Second chance/);
});

play('daily missions count, pay once and survive a restart', { server: player({ coins: 100, missions: {} }) }, async (d, server) => {
  let page = await d.open();
  assert.match(await page.textContent('#map-missions'), /0 of 3/);
  const [, goal] = await page.evaluate('missionsFor(dailySeed())[0]');
  const [kind] = await page.evaluate('missionsFor(dailySeed())[0]');
  await page.evaluate(([k, n]) => { Missions.add(k, n); persist(); }, [kind, goal - 1]);
  page = await d.open();
  await page.evaluate(k => { Missions.add(k); Missions.add(k); }, kind);
  await page.waitForFunction('NET.queue.length === 0');
  assert.strictEqual(server.count('/economy/mission'), 1);
  assert.deepStrictEqual([server.save.coins, await page.evaluate('coins')], [120, 120]);
  page = await d.open();
  assert.match(await page.textContent('#map-missions'), /1 of 3/);
});

play('missions stay hidden on a server without them', { server: player({}) }, async (d, server) => {
  const page = await d.open();
  assert.strictEqual(await page.isVisible('#map-missions'), false);
  await page.evaluate('Missions.add("lines", 500); Missions.best("combo", 9)');
  assert.strictEqual(server.count('/economy/mission'), 0);
});

play('missions: every goal is counted by real play', { server: player({ missions: {} }) }, async d => {
  const page = await d.open();
  const kinds = await page.evaluate(`(() => {
    const seen = new Set(); const count = Missions.count;
    Missions.count = (kind) => seen.add(kind);
    const place = shape => { tray = [{ id: 1, shape, color: COLORS[0] }, { id: 2, shape, color: COLORS[0] }, null]; const p = tray[0]; tray[0] = null; placePiece(p, 5, 0); finishClear(); };
    startClassic(); grid = grid.map((row, r) => row.map((_, c) => r >= 5 && c > 0 ? COLORS[0] : null));
    place({ cells: [[0,0],[1,0],[2,0]], w: 1, h: 3, name: 'post' });
    startLevel(1); levelWin(); startDailyChallenge(); levelWin();
    Missions.count = count;
    return [...seen];
  })()`);
  const wanted = await page.evaluate('[...new Set(MISSION_POOL.flat().map(m => m[0]))].filter(k => k !== "battle")');
  assert.deepStrictEqual(wanted.filter(k => !kinds.includes(k)), []);
});

// ---------- line preview, menus, music ------------------------------------------
play('a held piece lights up every line it would clear', {}, async d => {
  const page = await d.open();
  await page.evaluate(`startClassic();
    grid = grid.map((row, r) => row.map((_, c) => (r === 6 || c === 3) && !(r === 6 && c === 3) ? COLORS[0] : null));
    tray = [{ id: 901, shape: { cells: [[0,0]], w: 1, h: 1, name: 'dot' }, color: COLORS[1] }, null, null]; render();`);
  const [from] = await page.evaluate(`[trayEl.children[0]].map(e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })`);
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(from[0] + 5, from[1] - 20);
  const lit = () => page.evaluate('document.querySelectorAll(".will-clear").length');
  await page.evaluate('paintGhost(drag.piece.shape, 6, 3, drag.piece.color)');
  assert.strictEqual(await lit(), 15);
  await page.evaluate('paintGhost(drag.piece.shape, 0, 0, drag.piece.color)');
  assert.strictEqual(await lit(), 0);
  await page.evaluate('paintGhost(drag.piece.shape, 6, 3, drag.piece.color); cancelDrag()');
  assert.strictEqual(await lit(), 0);
  await page.mouse.up();
});

play('menus slide away, and a closing menu does not block the game', {}, async d => {
  const page = await d.open();
  await page.click('#map-settings');
  await page.waitForSelector('#settings-scrim .modal');
  await page.click('[data-close="settings-scrim"]');
  assert.strictEqual(await page.evaluate('getComputedStyle(document.getElementById("settings-scrim")).pointerEvents'), 'none');
  await page.waitForSelector('#settings-scrim', { state: 'hidden' });
  await page.click('#map-settings');                       // pulled down by its header
  await page.waitForTimeout(600);
  const box = await page.locator('#settings-title').boundingBox();
  await page.mouse.move(box.x + 20, box.y + 10); await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 150, { steps: 4 }); await page.mouse.up();
  await page.waitForSelector('#settings-scrim', { state: 'hidden' });
});

const fakeAudio = () => {
  window.Audio = class { constructor() { this.paused = true; this.volume = 1; this.on = {}; window.player = this; }
    addEventListener(k, f) { this.on[k] = f; } play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; } };
};
play('music: starts after a tap, can be chosen, and stops for ads and when away', { init: fakeAudio }, async d => {
  let page = await d.open();
  assert.strictEqual(await page.evaluate('!!window.player'), false);
  await page.click('#map-settings');
  await page.waitForFunction('window.player && !player.paused');       // the default is a mix
  await page.click('[data-track="night-bus"]');
  assert.deepStrictEqual(await page.evaluate('[player.src, player.paused]'), ['music/night-bus.mp3', false]);
  await page.evaluate('Music.adShowing(true)');
  assert.strictEqual(await page.evaluate('player.paused'), true);
  await page.evaluate('Music.adShowing(false)');
  assert.strictEqual(await page.evaluate('player.paused'), false);
  await page.evaluate('Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange"))');
  assert.strictEqual(await page.evaluate('player.paused'), true);
  await page.evaluate('delete document.hidden; document.dispatchEvent(new Event("visibilitychange"))');
  assert.strictEqual(await page.evaluate('player.paused'), false);
  await page.evaluate('player.on.ended()');                              // one track plays again
  assert.strictEqual(await page.evaluate('player.src'), 'music/night-bus.mp3');
  await page.click('#set-music');
  assert.strictEqual(await page.evaluate('player.paused'), true);
  page = await d.open();
  await page.click('#map-settings');
  assert.deepStrictEqual(await page.evaluate('[Music.choice, !!window.player, P.settings.sound]'), ['off', false, true]);
});

play('music: another app keeps playing until the player picks a track', { init: () => {
  window.GridShiftDisk = { readAll: () => '{}', write() {}, erase() {}, musicPlaying: () => true };
} }, async d => {
  const page = await d.open();
  await page.evaluate(fakeAudio);
  await page.click('#map-settings');
  assert.strictEqual(await page.evaluate('!!window.player'), false);
  await page.click('[data-track="mix"]');
  assert.strictEqual(await page.evaluate('player.paused'), false);
});

play('overdrive plays its own sound with the clear, recorded ahead of time', {}, async d => {
  const page = await d.open();
  const played = `(() => {
    const real = playClearSound, tape = playRecorded, seen = [];
    playClearSound = (ctx, out, id) => { seen.push(id); real(ctx, out, id, 1, 1); };
    playRecorded = (ctx, out, id) => { seen.push(recorded[id] ? "recorded" : "built"); tape(ctx, out, id); };
    startLevel(3); emptyBoard(); surgeCharge = SURGE_REQ; give(DOT, LINE3, LINE3); placePiece(tray[0], 4, 4);
    playClearSound = real; playRecorded = tape;
    return seen;
  })()`;
  const [surge, clear] = await page.evaluate('[OVERDRIVE_SOUND, ZONES[0].sound]');
  assert.deepStrictEqual(await page.evaluate(played), ['built', surge, clear]);
  await page.evaluate('finishClear(); audioReady(); readyClears()');
  await page.waitForFunction('recorded[OVERDRIVE_SOUND]', null, { timeout: 5000 });
  assert.deepStrictEqual(await page.evaluate(played), ['recorded', clear]);
  // the whole sound is on it: loud at once, silent at the end
  const [first, last] = await page.evaluate(`(() => { const all = recorded[OVERDRIVE_SOUND].getChannelData(0), top = part => part.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    return [top(all.slice(0, 4800)), top(all.slice(-4800))]; })()`);
  assert.ok(first > .1 && last < .01, first + ' ' + last);
});

play('clears are drawn at one pixel per layout pixel, and only a finish is sharper', { init: 'Object.defineProperty(window, "devicePixelRatio", { value: 2.8 })' }, async d => {
  const page = await d.open();
  await page.evaluate('startLevel(3); burstTiles(document.getElementById("fx-layer"), [{ x: 9, y: 9, size: 40, color: "#fff", delay: 0 }], 1)');
  const sizes = '[burst.scale, burst.canvas.width / burst.w, burst.canvas.clientWidth === burst.w]';
  assert.deepStrictEqual(await page.evaluate(sizes), [1, 1, true]);
  await page.evaluate('playFinish(document.getElementById("fx-layer"), "win_jump", { blocks: [], x: 0, y: 0, pitch: 44, size: 40, ink: false })');
  assert.deepStrictEqual(await page.evaluate(sizes), [1.5, 1.5, true]);
  await page.evaluate('stopFinish()');
  await page.waitForFunction('!burst.running', null, { timeout: 4000 });
  assert.deepStrictEqual(await page.evaluate(sizes), [1, 1, true]);
});

play('a dragged overdrive clears from the right cells without measuring the page', {}, async d => {
  const page = await d.open();
  await page.evaluate(`startLevel(3); emptyBoard(); grid[4][0] = grid[1][3] = COLORS[1]; surgeCharge = SURGE_REQ; give(DOT, LINE3, LINE3); render()`);
  await page.waitForTimeout(900);
  const real = await page.evaluate(`(() => { const box = (r, c) => { const b = cellAt(r, c).getBoundingClientRect(); return [b.left, b.top, b.width]; };
    window.reads = 0; window.count = false;
    const own = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () { if (count) reads++; return own.call(this); };
    const drop = placePiece; placePiece = (...a) => { count = true; drop(...a); count = false; window.drawn = burst.live.flatMap(b => b.tiles || []).map(t => [t.x, t.y, t.size]); window.at = parseFloat(toastEl.style.getPropertyValue("--play-top")); };
    return { cells: [box(4, 0), box(1, 3), box(4, 7)], middle: (boardEl.getBoundingClientRect().bottom + trayEl.getBoundingClientRect().top) / 2 }; })()`);
  await page.evaluate(`startDrag({ pointerType: 'touch', clientX: 200, clientY: 700, pointerId: 1, preventDefault() {} }, tray[0], trayEl.children[0].firstChild);
    drag.originR = 4; drag.originC = 3; onDragEnd()`);
  const seen = await page.evaluate('({ reads, drawn, at })');
  assert.strictEqual(seen.reads, 0);
  assert.strictEqual(seen.drawn.length, 15);
  for (const [x, y, size] of real.cells) assert.ok(seen.drawn.some(t => Math.abs(t[0] - x) < 1 && Math.abs(t[1] - y) < 1 && Math.abs(t[2] - size) < 1), JSON.stringify([x, y, size, seen.drawn]));
  assert.ok(Math.abs(seen.at - real.middle) < 1);
});

play('each zone has its own clear sound and look, and bought looks win', {}, async d => {
  const page = await d.open();
  const r = await page.evaluate(`(() => {
    const heard = []; playClearSound = (ctx, out, id) => heard.push(id);
    const scene = () => document.getElementById('zone-scene').innerHTML !== '', light = () => document.body.style.getPropertyValue('--orb1');
    const zones = [0, 1, 2, 3, 4, 5].map(z => { startLevel(z * 10 + 1); objectives.forEach(o => o.target = 9999); emptyBoard(); clearRow(); finishClear(); return scene() && light(); });
    const same = ZONES.some((z, i) => z.sound === ZONES[(i + 1) % ZONES.length].sound), known = ZONES.every(z => CLEAR_SOUNDS[z.sound] && ZONE_SCENES[z.sound]);
    startLevel(11); equipped.bg = 'bg_dusk'; applyBackgroundSkin();
    const bought = [scene(), light()];
    equipped.bg = 'bg_default'; equipped.orbs = 'orbs_cosmic'; startClassic(); emptyBoard(); clearRow();
    return { heard, zones, same, known, bought, classic: [scene(), light()] };
  })()`);
  assert.deepStrictEqual(r.heard, ['marimba', 'keys', 'impact', 'tiles', 'bubbles', 'crystal', 'impact']);
  assert.strictEqual(new Set(r.zones).size, 6);
  assert.deepStrictEqual([r.same, r.known, r.bought, r.classic], [false, true, [false, ''], [false, '']]);
});

play('winning a level plays the win sound, then a note for each star', { server: player({ currentLevel: 3 }) }, async d => {
  const page = await d.open();
  await page.evaluate(`window.heard = []; playClearSound = (ctx, out, id) => { if (ctx === audioCtx) heard.push(id); };   // not what is recorded for later
    playStarSound = (ctx, out, id, i) => heard.push(i);
    startLevel(3); busy = false; winLevel(); window.stars = P.levelResults[3].stars;`);
  await page.waitForSelector('#end-scrim.open');
  await page.waitForTimeout(1600);
  const { heard, stars } = await page.evaluate('({ heard, stars })');
  assert.deepStrictEqual(heard.slice(heard.indexOf('bloom')), ['bloom', 0, 1, 2].slice(0, stars + 1));
  await page.evaluate('heard.length = 0; startLevel(3); levelFail("No moves left")');
  assert.deepStrictEqual(await page.evaluate('heard'), ['fail']);
});

play('overdrive with a clear leaves room for music at full volume', {}, async d => {
  const page = await d.open();
  const peak = await page.evaluate(async () => {
    let top = 0;
    for (const id of Object.keys(CLEAR_SOUNDS)) {
      const ctx = new OfflineAudioContext(1, 48000, 48000), out = ctx.createGain();
      out.gain.value = .5; out.connect(ctx.destination);            // the game's own effects level
      playClearSound(ctx, out, OVERDRIVE_SOUND);
      playClearSound(ctx, out, id, 5, 1);
      top = Math.max(top, ...(await ctx.startRendering()).getChannelData(0).map(Math.abs));
    }
    return top;
  });
  assert.ok(peak < .58, 'peak ' + peak);                              // music reaches .34
});

play('changing the song moves nothing in Settings', { init: fakeAudio }, async d => {
  const page = await d.open();
  await page.click('#map-settings');
  await page.waitForTimeout(600);
  const places = () => page.evaluate('[...document.querySelectorAll("#settings-scrim :is(.track, .volume, .set-row)")].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join(" ")');
  const before = await places();
  for (const id of ['night-bus', 'slow-sunday', 'rainy-window', 'mix']) {
    await page.click(`[data-track="${id}"]`);
    await page.waitForTimeout(250);
    assert.strictEqual(await places(), before, id);
  }
});

play('a tap right after a menu is swiped closed still counts', {}, async d => {
  const page = await d.open();
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const middle = s => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, s);
  for (const wait of [60, 150, 250, 350, 150, 60]) {
    await page.evaluate('document.getElementById("map-settings").click()');
    await page.waitForTimeout(600);
    const [x, y] = await middle('#settings-title');
    await touch('touchStart', x, y);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', x, y + i * 30); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(wait);
    await touch('touchStart', ...await middle('#map-stats')); await page.waitForTimeout(30); await touch('touchEnd');
    await page.waitForFunction('document.getElementById("summary-scrim").classList.contains("open")', null, { timeout: 2000 });
    await page.evaluate('document.getElementById("summary-scrim").classList.remove("open")');
    await page.waitForTimeout(400);
  }
});

play('a line clear bursts, cleans up after itself, and stays still with reduced motion', {}, async d => {
  const page = await d.open();
  await page.evaluate('startClassic(); emptyBoard(); clearRow()');
  assert.deepStrictEqual(await page.evaluate('[burst.live.length, burst.live[0].tiles.length, burst.live[0].lines.length, document.querySelectorAll(".cell.clearing").length]'), [1, 8, 1, 8]);
  await page.waitForFunction('!burst.running && !document.querySelector(".cell.clearing")', null, { timeout: 4000 });
  assert.strictEqual(await page.evaluate('burst.g.getImageData(0, 0, burst.canvas.width, burst.canvas.height).data.some(Boolean)'), false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate('emptyBoard(); clearRow()');
  assert.strictEqual(await page.evaluate('burst.live.length'), 0);
});

play('glowing tiles and the pulsing preview lie exactly on their cells, and go away with them', { server: player({ currentLevel: 20 }) }, async d => {
  const page = await d.open();
  for (const [ink, focus] of [[false, true], [true, true], [false, false], [true, false]]) {
    const [off, lit, after] = await page.evaluate(`P.settings.minimalist = ${ink}; P.settings.focusUI = ${focus}; applyMinimalistStyle(); startLevel(3); emptyBoard();
      targets = ['0,0', '2,3', '5,7']; for (let c = 1; c < 8; c++) grid[5][c] = '#fff'; give({ name: 'dot', cells: [[0, 0]] }, LINE3, LINE3);
      var gap = (el, r, c) => { const a = el.getBoundingClientRect(), b = cellAt(r, c).getBoundingClientRect(); return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) + Math.abs(a.y + a.height / 2 - b.y - b.height / 2); };
      paintGhost(tray[0].shape, 5, 0, '#35d5bf');
      var off = Math.max(...[...targetLayer.children].map(el => gap(el, ...el.dataset.at.split(',').map(Number))), ...[...previewLayer.children].map((el, c) => gap(el, 5, c)));
      var lit = previewLayer.children.length;
      placePiece(tray[0], 5, 0); clearPreview();
      [off, lit, [targetLayer.children.length, previewLayer.children.length]]`);
    assert.ok(off < 1, `${ink} ${focus} ${off}`);
    assert.strictEqual(lit, ink ? 0 : 8);
    assert.deepStrictEqual(after, [2, 0]);
    await page.evaluate('finishClear()');
  }
});

play('a surge leaves empty cells as they are, and the next pickup does not cut its vibration', { init: 'window.felt = []; window.GridShiftTouch = { vibrate: p => felt.push(JSON.parse(p)) }' }, async d => {
  const page = await d.open();
  await page.evaluate(`startLevel(3); emptyBoard(); busy = false; targets = ['5,7']; grid[5][2] = '#5ca9ff'; surgeCharge = SURGE_REQ; give({ name: 'dot', cells: [[0, 0]] }, LINE3, LINE3); render();
    felt.length = 0; placePiece(tray[0], 5, 0)`);
  // the surge clears row 5 and column 0: two blocks, the rest is empty
  assert.deepStrictEqual(await page.evaluate(`[document.querySelectorAll('.cell.clearing').length, document.querySelectorAll('.cell.leaving').length,
    [...document.querySelectorAll('.cell.leaving')].every(el => getComputedStyle(el).visibility === 'visible'), targetLayer.children.length]`), [2, 13, true, 0]);
  const tiles = await page.evaluate('burst.live.flatMap(b => b.tiles || []).map(t => t.empty)');
  assert.deepStrictEqual([tiles.length, tiles.filter(Boolean).length], [15, 13]);
  // far from the piece an empty cell shows nothing yet
  const shown = await page.evaluate(`(() => { const r = cellAt(5, 7).getBoundingClientRect(); burst.live = burst.live.filter(b => b.tiles).map(b => ({ ...b, start: performance.now(), lines: [], tiles: b.tiles.map(t => ({ ...t, mark: false, delay: 500 })) }));
    paintBursts(performance.now()); return burst.g.getImageData((r.x + r.width / 2) * burst.scale, (r.y + r.height / 2) * burst.scale, 1, 1).data[3]; })()`);
  assert.strictEqual(shown, 0);
  await page.evaluate(`startDrag({ type: 'pointerdown', pointerType: 'touch', clientX: 200, clientY: 700, pointerId: 1, preventDefault() {} }, tray[1], trayEl.children[1].firstChild); cancelDrag()`);
  assert.strictEqual(await page.evaluate('JSON.stringify(felt.at(-1)) === JSON.stringify(HAPTICS.surge)'), true);
  await page.evaluate('finishClear()');
  assert.strictEqual(await page.evaluate("document.querySelectorAll('.cell.leaving, .cell.clearing').length"), 0);
});

play('every clear and overdrive sound plays, for any number of lines and combo', {}, async d => {
  const page = await d.open();
  const loud = await page.evaluate(async () => {
    const out = {};
    for (const id of [...Object.keys(CLEAR_SOUNDS), ...Object.keys(OVERDRIVE_SOUNDS), ...Object.keys(RESULT_SOUNDS)]) for (const [lines, combo] of [[1, 1], [5, 9]]) {
      const ctx = new OfflineAudioContext(2, 48000, 48000);
      playClearSound(ctx, ctx.destination, id, lines, combo);
      out[id + lines] = Math.max(...(await ctx.startRendering()).getChannelData(0).map(Math.abs));
    }
    return out;
  });
  for (const [id, peak] of Object.entries(loud)) assert.ok(peak > .1 && peak <= 1, id + ' ' + peak);
  assert.ok(await page.evaluate('CLEAR_SOUND in CLEAR_SOUNDS && OVERDRIVE_SOUND in OVERDRIVE_SOUNDS && WIN_SOUND in RESULT_SOUNDS'));
});

play('Relax has no task, not even in an older save, and a bought background replaces its sky', {}, async d => {
  let page = await d.open();
  const shown = id => page.evaluate(`getComputedStyle(document.querySelector('${id}')).display !== 'none'`);
  await page.evaluate('startRelax()');
  assert.deepStrictEqual(await page.evaluate('[targets.length, document.getElementById("mode-title").textContent]'), [0, 'Relax']);
  assert.deepStrictEqual([await shown('#objective-panel'), await shown('#relax-sky')], [false, true]);
  await page.evaluate('for (let i = 0; i < 3; i++) { emptyBoard(); clearRow(); finishClear(); }');
  assert.strictEqual(await page.evaluate('targets.length'), 0);
  await page.evaluate('targets = ["3,3", "4,4"]; saveSnapshot()');
  page = await d.open();
  await page.evaluate('restoreSnapshot(P.session)');
  assert.deepStrictEqual(await page.evaluate('[mode, targets.length]'), ['relax', 0]);
  await page.evaluate('equipped.bg = SKINS.bg.find(s => s.id !== "bg_default").id; applyBackgroundSkin()');
  assert.strictEqual(await shown('#relax-sky'), false);
  await page.evaluate('equipped.bg = "bg_default"; applyBackgroundSkin(); startClassic()');
  assert.strictEqual(await shown('#relax-sky'), false);
});

play('the home screen shows the name above the blocks and fits common phones', {}, async d => {
  const page = await d.open();
  await page.evaluate('document.querySelector(".missions-chip").hidden = false');
  for (const [width, height] of [[320, 568], [360, 660], [360, 701], [360, 780], [384, 832], [412, 915]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(h => innerHeight === h, height);
    const at = await page.evaluate(`Object.fromEntries(['home-logo', 'home-blocks', 'play-buttons', 'missions-chip', 'journey-play', 'map-classic', 'map-battle', 'map-bottom'].map(c => {
      const r = document.querySelector('.' + c + ', #' + c).getBoundingClientRect(); return [c, [r.top, r.bottom, r.right]]; }))`);
    assert.ok(Math.max(at['map-classic'][2], at['map-battle'][2]) <= width, `too wide at ${width}`);
    if (at['home-blocks'][1]) assert.ok(at['home-logo'][1] <= at['home-blocks'][0], `name over the blocks at ${height}`);
    assert.ok(at['play-buttons'][1] <= at['missions-chip'][0] && at['missions-chip'][1] <= at['journey-play'][0] && at['journey-play'][1] <= at['map-bottom'][0], `buttons overlap at ${height}`);
    assert.ok(at['map-bottom'][1] <= height + 1, `cut off at ${height}: ${at['map-bottom'][1]}`);
  }
});

play('the map header has room for a high level and a saved Classic game', { server: player({ currentLevel: 128 }) }, async d => {
  const page = await d.open();
  await page.evaluate('startClassic(); levelScore = 12522; P.classicBest = 12522; grid[7][0] = "#fff"; saveSnapshot(); openMap()');
  assert.strictEqual(await page.textContent('#map-classic'), 'Resume Classic \u00b7 12,522');
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 780 });
    await page.waitForFunction(w => innerWidth === w, width);
    await page.evaluate('document.body.classList.add("map-expanded"); openMap()');
    const r = await page.evaluate(`(() => { const box = q => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom]; };
      return { home: box('#focus-map-toggle'), coins: box('.map-top .coins'), play: box('#map-now'), level: box('.map-node.current'), scroll: box('#map-scroll'), shown: ['.journey-action', '.map-bottom'].map(q => document.querySelector(q).offsetHeight) }; })()`);
    assert.ok(r.home[0] >= 12 && r.home[1] < r.coins[0] && r.coins[1] <= width - 12, JSON.stringify(r));
    assert.ok(r.play[0] >= 12 && r.play[1] <= width - 12 && r.play[3] <= 780, JSON.stringify(r));
    assert.ok(r.level[2] > r.home[3] && r.level[3] < r.play[2], 'the next level is in view: ' + JSON.stringify(r));
    assert.deepStrictEqual([r.shown, r.scroll[2], r.scroll[3]], [[0, 0], 0, 780]);
  }
});

play('the staircase: nothing overlaps or leaves the screen, and only levels that are open can be tapped', { server: player({ currentLevel: 47 }) }, async d => {
  const page = await d.open();
  for (const width of [320, 412]) {
    await page.setViewportSize({ width, height: 780 });
    await page.waitForFunction(w => innerWidth === w, width);
    await page.evaluate('document.body.classList.add("map-expanded"); openMap()');
    const bad = await page.evaluate(`(() => {
      const box = el => { const r = document.createRange(); r.selectNodeContents(el); return el.matches('.stair-sign') ? r.getBoundingClientRect() : el.getBoundingClientRect(); };
      const cubes = [...document.querySelectorAll('.map-node')], parts = [...document.querySelectorAll('.map-chest, .stair-sign')], bad = [];
      const meet = (a, b, gap) => a.left < b.right - gap && b.left < a.right - gap && a.top < b.bottom - gap && b.top < a.bottom - gap;
      [...cubes, ...parts].forEach(el => { const b = box(el); if (b.left < 0 || b.right > innerWidth) bad.push('off screen: ' + el.textContent); });
      parts.forEach((a, i) => { parts.slice(i + 1).forEach(b => { if (meet(box(a), box(b), 0)) bad.push(a.textContent + ' / ' + b.textContent); });
        cubes.forEach(b => { if (meet(box(a), box(b), 14)) bad.push(a.textContent + ' / level ' + b.textContent); }); });
      return bad; })()`);
    assert.deepStrictEqual(bad, [], 'at ' + width);
  }
  assert.deepStrictEqual(await page.evaluate("[...document.querySelectorAll('.map-node')].map((el, i) => el.disabled === (i >= 47)).includes(false)"), false);
  await page.click('.map-node.current');
  assert.match(await page.textContent('#intro-title'), /Level 47/);
  await page.click('#intro-play');
  assert.strictEqual(await page.evaluate('level.id'), 47);
});

play('a chest on the staircase: tapped when ready, only once, and it says how many stars are missing', { server: player({ coins: 10, currentLevel: 13, levelResults: { ...stars, 11: { stars: 2, highScore: 1 } } }) }, async (d, server) => {
  const page = await d.open();
  await synced(page);
  await page.evaluate("P.settings.finishOffered = true; P.name = 'Test'; document.querySelectorAll('.scrim.open').forEach(el => el.classList.remove('open'))");
  await page.click('#map-open');
  assert.deepStrictEqual(await page.evaluate("[...document.querySelectorAll('.map-chest')].slice(0, 2).map(el => el.textContent)"), ['Open me!', '2 of 15 stars']);
  await page.locator('.map-chest').nth(1).click();
  assert.match(await page.textContent('#toast'), /15.*Lantern Vale/);
  assert.strictEqual(await page.locator('#end-scrim.open').count(), 0);
  await page.locator('.map-chest').first().click();
  await page.waitForSelector('#end-scrim.open');
  await synced(page);
  assert.strictEqual(server.save.coins, 160);
  await page.click('#end-buttons .primary');
  assert.strictEqual(await page.textContent('.map-chest'), 'Opened');
  await page.locator('.map-chest').first().click();
  assert.strictEqual(await page.locator('#end-scrim.open').count(), 0);
  assert.strictEqual(server.count('/economy/chest'), 1);
});

play('every button on the end screens does its job', { server: player({ currentLevel: 3 }) }, async d => {
  const page = await d.open();
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  const press = async text => {
    await page.waitForSelector('#end-scrim.open');
    await page.click(`#end-buttons button:has-text("${text}")`);
    await page.waitForFunction('!document.getElementById("end-scrim").classList.contains("open")');
    return page.evaluate('[document.body.classList.contains("on-map") ? "home" : mode, levelDone, busy, document.getElementById("intro-scrim").classList.contains("open")]');
  };
  const end = async (code, title) => {
    await page.evaluate(`document.querySelectorAll('.scrim.open').forEach(e => e.classList.remove('open')); ${code}`);
    await page.waitForSelector('#end-scrim.open');
    assert.strictEqual(await page.textContent('#end-title'), title);
  };
  const stars = n => `startLevel(3); levelDone = true; showLevelEnd(true, { stars: ${n}, reward: 10, firstClear: false, best: 900 })`;
  for (const n of [1, 2, 3]) {
    await end(stars(n), 'Level 3 complete!');
    assert.strictEqual(await page.locator('#end-body .end-stars span:not(.off)').count(), n);
  }
  assert.match(await page.textContent('#end-body .res-tiles'), /900Best/);
  assert.strictEqual((await press('Next level'))[3], true);
  await end(stars(1), 'Level 3 complete!');
  assert.strictEqual((await press('Map'))[0], 'home');

  const lost = 'startLevel(3); levelDone = true; showLevelEnd(false, { reason: "Out of moves", ratio: .6 })';
  await end(lost, 'Level failed');
  assert.strictEqual((await press('Retry'))[0], 'journey');
  assert.strictEqual(await page.evaluate('level.id'), 3);
  await end(lost, 'Level failed');
  assert.strictEqual((await press('Map'))[0], 'home');

  const close = 'startLevel(3); movesLeft = 0; levelDone = busy = true; showRescueOffer("Out of moves", .8)';
  await end(close, 'So close!');
  assert.deepStrictEqual((await press('Free second chance')).slice(0, 3), ['journey', false, false]);
  assert.strictEqual(await page.evaluate('movesLeft'), 5);
  await end(close, 'So close!');
  await page.click('#end-buttons button:has-text("Give up")');
  assert.strictEqual((await press('Retry'))[0], 'journey');         // giving up leads to the plain result

  await end('P.classicBest = 50; startClassic(); levelScore = 80; classicOver()', 'New best score!');
  assert.match(await page.textContent('#end-body'), /80Best 80/);
  assert.deepStrictEqual((await press('Play again')).slice(0, 3), ['classic', false, false]);
  await end('levelScore = 20; classicOver()', 'No room left');
  assert.strictEqual((await press('Map'))[0], 'home');

  await end('P.gauntletBest = 50; startGauntlet(); levelScore = 90; gauntletOver()', 'Gauntlet over');
  assert.match(await page.textContent('#end-body'), /90New best score!/);
  assert.deepStrictEqual((await press('Run it back')).slice(0, 3), ['gauntlet', false, false]);
  await end('levelScore = 10; gauntletOver()', 'Gauntlet over');
  assert.match(await page.textContent('#end-body'), /10Best 90/);
  assert.strictEqual((await press('Map'))[0], 'home');

  await end('startLevel(3); level = { ...level, isDaily: true }; levelDone = true; showLevelEnd(true, { stars: 3, reward: 10, firstClear: true, best: 0 })', 'Daily challenge complete!');
  assert.strictEqual(await page.locator('#end-buttons button').count(), 1);
  assert.strictEqual((await press('Map'))[0], 'home');
});

play('2x coins on a finished level pays the reward once more and goes away', { server: player({ currentLevel: 3 }) }, async d => {
  const page = await d.open();
  await page.waitForSelector('#brand-splash', { state: 'detached' });
  await page.evaluate(`window.BPAdsBridge = { isReady: () => true, showInterstitial() {}, showRewarded: async () => true };
    startLevel(3); levelDone = true; showLevelEnd(true, { stars: 2, reward: 40, firstClear: true, best: 0 })`);
  await page.click('#end-buttons button:has-text("coins")');
  await page.waitForFunction('document.getElementById("end-reward-num").textContent === "80"');
  assert.strictEqual(await page.locator('#end-buttons button').count(), 2);
  await synced(page);
  assert.deepStrictEqual(d.server.log.filter(r => r.path === '/economy/ad-reward').map(r => [r.body.placement, r.body.level]), [['double', 3]]);
});

play('special blocks and their goal icons each have their own picture, in both looks', { server: player({ currentLevel: 20 }) }, async d => {
  const page = await d.open();
  await page.waitForFunction('window.blockPicture("ice")');
  for (const ink of [false, true]) {
    const seen = await page.evaluate(`P.settings.minimalist = ${ink}; applyMinimalistStyle(); startLevel(3); emptyBoard(); targets = ['0,0', '0,1'];
      grid[0][1] = '#5ca9ff'; grid[1][0] = grid[1][1] = ICE_COLOR; iceHP['1,0'] = 2; iceHP['1,1'] = 1; grid[1][2] = CRATE_COLOR; crateCells['1,2'] = true;
      grid[1][3] = STONE_COLOR; grid[1][4] = grid[1][5] = GEM_BLOCK_COLOR; gemCells['1,4'] = GEM_COLORS[0]; gemCells['1,5'] = GEM_COLORS[1];
      objectives = ['targets', 'gems', 'ice', 'crates', 'lines'].map(kind => ({ kind, target: 5, progress: 0 })); render();
      const look = e => getComputedStyle(e).backgroundImage;
      [[0, 1, 2, 3, 4, 5].map(c => look(cellAt(1, c))).concat([0, 1].map(c => look(targetLayer.children[c]))), [...document.querySelectorAll('.obj-chip .pip')].map(look)]`);
    for (const list of seen) {
      assert.ok(list.every(x => /^url\("(data:image\/svg|blob:)/.test(x)), JSON.stringify(list.map(x => x.slice(0, 40))));
      assert.strictEqual(new Set(list).size, list.length);
    }
    const sizes = await page.evaluate(list => Promise.all(list.map(u => new Promise(done => { const i = new Image(); i.onload = () => done(true); i.onerror = () => done(false); i.src = u.slice(5, -2); }))), seen.flat());
    assert.ok(sizes.every(Boolean));
  }
});

play('the Relax board sits between the top bar and the pieces', {}, async d => {
  const page = await d.open();
  await page.evaluate('startRelax()');
  for (const [width, height] of [[360, 660], [384, 800], [412, 915]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(h => innerHeight === h, height);
    await page.waitForTimeout(100);
    const [above, below] = await page.evaluate(`(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return [r('.board').top - r('body > header').bottom, r('.tray-row').top - r('.board').bottom]; })()`);
    assert.ok(above >= 6 && Math.abs(above - below) < 60, `${above} over, ${below} under at ${height}`);
  }
});

play('levels have a few rotates, which can be earned back; Relax and Gauntlet have no limit', { server: player({ currentLevel: 20, items: { hammer: 0, bomb: 0, shuffle: 0, rotate: 1 } }) }, async d => {
  let page = await d.open();
  await synced(page);
  const label = () => page.textContent('#pu-bar .cnt');
  const turn = i => page.evaluate(`busy = false; armPowerup('rotate'); openRotateChooser(tray[${i}]); turnRotatePreview('cw'); applyRotateChoice(); disarmPowerup()`);
  const flat = 'give(LINE3, LINE3, LINE3)';
  await page.evaluate(`startLevel(3, 'hard'); ${flat}`);
  assert.strictEqual(await label(), '4');                                      // 3, and 1 owned
  await turn(0);
  await turn(0);                                                               // the same piece again is free
  assert.deepStrictEqual([await label(), await page.evaluate('rotatesLeft')], ['3', 2]);
  await turn(1); await turn(2);
  assert.deepStrictEqual(await page.evaluate('[rotatesLeft, P.items.rotate]'), [0, 1]);
  // it is still so after closing the app
  page = await d.open();
  await synced(page);
  await page.evaluate('restoreSnapshot(P.session)');
  assert.deepStrictEqual([await label(), await page.evaluate('[rotatesLeft, tray.every(p => p.turned)]')], ['1', [0, true]]);
  // the owned one goes last, and the server hears of it
  await page.evaluate(flat); await turn(0);
  await synced(page);
  assert.deepStrictEqual([await label(), await page.evaluate('P.items.rotate')], ['0', 0]);
  assert.strictEqual(d.server.log.filter(r => r.path === '/economy/use-item' && r.body.id === 'rotate').length, 1);
  const dim = () => page.evaluate('document.querySelector("#pu-bar .pu-btn").classList.contains("none")');
  assert.strictEqual(await dim(), false);                                      // the turned piece can still be turned
  await page.evaluate('emptyBoard(); placePiece(tray[0], 0, 0)');
  assert.strictEqual(await dim(), true);
  await page.evaluate(`${flat}; armPowerup('rotate')`);
  assert.deepStrictEqual(await page.evaluate('[armedPowerup, toastEl.textContent]'), [null, 'No rotates left. Clear 2 lines at once to earn one']);
  // two lines at once give one back, one line does not
  await page.evaluate('objectives.forEach(o => o.target = 99); emptyBoard(); clearRow(); finishClear()');
  assert.strictEqual(await label(), '0');
  await page.evaluate(`emptyBoard(); for (let c = 0; c < 7; c++) grid[6][c] = grid[7][c] = '#fff'; give({ name: 'two', cells: [[0, 0], [1, 0]], w: 5 }, LINE3, LINE3); placePiece(tray[0], 6, 7); finishClear()`);
  assert.strictEqual(await label(), '1');
  await page.evaluate('levelDone = busy = true; acceptRescue()');
  assert.strictEqual(await label(), '3');
  // other modes
  await page.evaluate("startLevel(3, 'easy')");
  assert.strictEqual(await label(), '5');
  await page.evaluate("P.items.rotate = 2; startLevelSpec({ ...journeySpec(3, 'easy'), isDaily: true }); earnRotates(1)");
  assert.strictEqual(await label(), '3');
  for (const start of ['startRelax()', 'startGauntlet()']) {
    await page.evaluate(`${start}; ${flat}`); await turn(0); await turn(1);
    assert.strictEqual(await label(), 'Free');
  }
  assert.strictEqual(await page.evaluate('P.items.rotate'), 2);
});

play('a level promises exactly the goals and blocks that its board has', { server: player({ currentLevel: 121 }) }, async d => {
  const page = await d.open();
  const wrong = await page.evaluate(`(() => {
    const wrong = [];
    for (let n = 1; n <= 120; n++) for (const how of ['easy', 'hard']) {
      P.journeyDifficulty = how;
      showLevelIntro(n);
      const rows = [...document.querySelectorAll('#intro-objs .goal')].map(el => el.children[2].textContent + el.children[1].textContent);
      rows.push(document.getElementById('intro-blocks') ? parseInt(document.getElementById('intro-blocks').textContent) : 0);
      startLevel(n, how); persist(); P.session = null; P.sessions = {};
      const blocks = grid.flat().filter(c => c === STONE_COLOR || c === GEM_BLOCK_COLOR).length;
      const real = objectives.map(o => OBJ_META[o.kind].short + o.target.toLocaleString());
      real.push(blocks);
      if (rows.join() !== real.join()) wrong.push([n, how, rows.join(), real.join()]);
    }
    return wrong;
  })()`);
  assert.deepStrictEqual(wrong, []);
});

play('rotates: the Daily gives none back, Gauntlet never runs out, and a chest adds an extra', { server: player({ coins: 10, currentLevel: 6, levelResults: stars, items: { hammer: 0, bomb: 0, shuffle: 0, rotate: 0 } }) }, async (d, server) => {
  const page = await d.open();
  await synced(page);
  const label = () => page.textContent('#pu-bar .cnt');
  const twoLines = `emptyBoard(); for (let c = 0; c < 7; c++) grid[6][c] = grid[7][c] = '#fff'; give({ name: 'two', cells: [[0, 0], [1, 0]], w: 5 }, LINE3, LINE3); placePiece(tray[0], 6, 7); finishClear()`;
  const turnAll = `busy = false; give(LINE3, LINE3, LINE3); for (const piece of tray) { openRotateChooser(piece); turnRotatePreview('cw'); applyRotateChoice(); }`;
  await page.evaluate(`startDailyChallenge(); objectives.forEach(o => o.target = 99); ${turnAll}`);
  assert.strictEqual(await label(), '0');
  await page.evaluate(twoLines);
  assert.strictEqual(await label(), '0');
  await page.evaluate('levelDone = busy = true; acceptRescue()');
  assert.strictEqual(await label(), '0');
  await page.evaluate(`startGauntlet(); for (let i = 0; i < 5; i++) { ${turnAll} }`);
  assert.deepStrictEqual([await label(), await page.evaluate('[rotatesAvailable() === Infinity, tray.every(canTurn)]')], ['Free', [true, true]]);
  server.chestGift = 'rotate';
  await page.evaluate('openMap(); document.querySelector(".map-chest.ready").click()');
  await page.waitForSelector('#end-scrim.open');
  await page.evaluate('startLevel(3, "easy")');
  assert.strictEqual(await label(), '6');
});

play('with no rotates left, a level ends when nothing fits, also right after the last one', { server: player({ currentLevel: 20 }) }, async d => {
  const page = await d.open();
  await page.evaluate(`startLevel(3); busy = false; emptyBoard(); grid = grid.map((row, r) => row.map((_, c) => c === 0 && r < 3 ? null : (r + c) % 7 || r === 3 ? '#fff' : null));
    const flat = PIECES.find(p => p.name === 'd3h'), other = { name: 'x', cells: [[0,0],[0,1],[0,2],[0,3],[1,0]], w: 1 };
    var pieces = () => { tray = [flat, other, null].map(shape => shape && { id: ++pieceId, shape: { ...shape }, color: '#35d5bf' }); held = { id: ++pieceId, shape: { ...other }, color: '#35d5bf' }; render(); }; pieces()`);
  assert.deepStrictEqual(await page.evaluate('[trayHasMove(), hasPlayableRecovery()]'), [false, 'rotate']);
  assert.strictEqual(await page.evaluate('rotatesLeft = 0; hasPlayableRecovery()'), false);
  await page.evaluate("rotatesLeft = 1; render(); openRotateChooser(tray[1]); turnRotatePreview('cw'); applyRotateChoice()");      // wasted on the wrong piece
  await page.waitForSelector('#end-scrim.open');
  assert.strictEqual(await page.evaluate('levelDone'), true);
});

play('the results show stars, score and coins, or how close it was', { server: player({ currentLevel: 3 }) }, async d => {
  const page = await d.open();
  await page.evaluate('startLevel(3); levelScore = 1234; showLevelEnd(true, { stars: 2, reward: 86, firstClear: true, best: 1234 })');
  assert.strictEqual(await page.getAttribute('#end-body .end-stars', 'aria-label'), '2 of 3 stars');
  assert.strictEqual(await page.locator('#end-body .end-stars .off').count(), 1);
  assert.match(await page.textContent('#end-body .res-tiles'), /1,234Score/);
  await page.waitForFunction('document.getElementById("end-reward-num").textContent === "86"');
  await page.evaluate('showLevelEnd(false, { reason: "Out of moves", ratio: .6 })');
  assert.match(await page.textContent('#end-body'), /60% done/);
});

test('every music track is there', async () => {
  const list = [...fs.readFileSync(path.join(ROOT, 'music.js'), 'utf8').matchAll(/\["([a-z-]+)", "[A-Z]/g)].map(m => m[1]).filter(id => id !== 'mix');
  assert.strictEqual(list.length, 4);
  for (const id of list) assert.ok(fs.statSync(path.join(ROOT, 'music', id + '.mp3')).size > 200000, id);
});

// ---------- long play ----------------------------------------------------------
for (const [name, start, over] of [
  ['easy levels', 'startLevel(n, "easy")'], ['hard levels', 'startLevel(n, "hard")'],
  ['relax', 'startRelax()'], ['gauntlet', 'startGauntlet()'], ['classic', 'startClassic()'],
]) play('long play: ' + name, { server: player({ currentLevel: 200 }) }, async d => {
  const page = await d.open();
  const result = await page.evaluate(`(async () => {
    const shut = () => document.getElementById('end-scrim').classList.remove('open');
    const problems = new Set(); let ends = 0, wins = 0, moves = 0;
    const until = performance.now() + 9000;
    for (let n = 1; performance.now() < until; n++) {
      if ('${name}' !== 'relax' || n === 1) { P.session = null; P.parked = {}; ${start}; }
      busy = false;
      for (let i = 0; i < 400 && !levelDone && performance.now() < until; i++) {
        let best = null;
        for (const piece of [...tray, held].filter(Boolean)) for (let turn = 0, shape = piece.shape; turn < (mode === 'classic' ? 1 : 4); turn++, shape = rotateShape(shape, 'cw'))
          for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (canPlace(shape, r, c)) {
            shape.cells.forEach(([y, x]) => grid[r + y][c + x] = '#fff');
            let score = Math.random();
            for (let k = 0; k < 8; k++) { if (grid[k].every(Boolean)) score += 20; if (grid.every(row => row[k])) score += 20;
              for (let m = 0; m < 8; m++) if (isHole(k, m)) score -= 3; }
            shape.cells.forEach(([y, x]) => grid[r + y][c + x] = null);
            for (const [y, x] of shape.cells) for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const g = grid[r + y + a]; if (!g || g[c + x + b] !== null) score += .5; }
            if (!best || score > best.score) best = { score, piece, shape, r, c };
          }
        if (best) {
          best.piece.shape = best.shape;
          if (best.piece === held) held = null;
          placePiece(best.piece, best.r, best.c); finishClear(); moves++;
        } else if (mode !== 'classic' && !held && tray.filter(Boolean).length) {
          const k = tray.findIndex(Boolean); held = tray[k]; tray[k] = null; render(); afterTurn(false);
        } else { problems.add('stuck with nothing to play'); break; }
        if (mode !== 'gauntlet' && !levelDone && !busy && !trayHasMove() && !hasPlayableRecovery()) problems.add('no move and no end');
        if (busy && !levelDone && mode !== 'gauntlet') problems.add('input stayed blocked');
        if (!levelDone && (tray.length !== 3 || tray.every(p => !p))) problems.add('empty tray');
        if (!Number.isInteger(coins) || coins < 0) problems.add('bad coins ' + coins);
        if (mode === 'gauntlet' && busy) break;
        if (i % 40 === 0) await new Promise(r => setTimeout(r));
      }
      ends++;
      if (levelDone && objectives.every(o => o.progress >= o.target)) wins++;
      await new Promise(r => setTimeout(r)); shut();
    }
    return { problems: [...problems], ends, wins, moves };
  })()`);
  console.log(name, JSON.stringify(result));
  assert.deepStrictEqual(result.problems, []);
  assert.ok(result.moves > 100);
});
