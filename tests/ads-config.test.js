// Run with: node --test tests/ads-config.test.js
// Uses a fake AdMob plugin. No ad is ever requested from Google.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const GOOGLE_TEST = 'ca-app-pub-3940256099942544/';
const REWARDED = 'ca-app-pub-1111111111111111/2222222222'; // made-up fixtures
const INTERSTITIAL = 'ca-app-pub-1111111111111111/3333333333';

function configSource({ release, rewarded = '', interstitial = '', devices = [] }) {
  let s = read('build-config.js');
  const set = (re, value) => { assert.match(s, re); s = s.replace(re, value); };
  set(/var release = (true|false);/, `var release = ${release};`);
  set(/rewarded: '[^']*',/, `rewarded: '${rewarded}',`);
  set(/interstitial: '[^']*'/, `interstitial: '${interstitial}'`);
  set(/var TEST_DEVICES = \[[^\]]*\];/, `var TEST_DEVICES = ${JSON.stringify(devices)};`);
  return s;
}

async function launch(options, { verification = false } = {}) {
  const calls = [], handlers = {};
  const AdMob = {
    addListener: async (n, f) => { handlers[n] = f; },
    requestConsentInfo: async () => ({}),
    showConsentForm: async () => ({ canRequestAds: true }),
    initialize: async o => { calls.push(['initialize', o]); },
    prepareRewardVideoAd: async o => { calls.push(['rewarded', o]); handlers.onRewardedVideoAdLoaded(); },
    prepareInterstitial: async o => { calls.push(['interstitial', o]); handlers.interstitialAdLoaded(); },
    showRewardVideoAd: async () => { handlers.onRewardedVideoAdReward(); handlers.onRewardedVideoAdDismissed(); },
  };
  const window = {
    Capacitor: { Plugins: { AdMob } },
    dispatchEvent() {},
    netFetch: async url => ({ ok: true, json: async () =>
      url === '/ads/verification-mode' ? { required: verification }
        : url === '/ads/intent' ? { token: 'tok' } : { redeemed: true } }),
  };
  const context = vm.createContext({
    window, console: { warn() {} }, Event: class {},
    setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout,
    localStorage: { getItem: () => 'adult', setItem() {} },
    document: { readyState: 'complete', querySelector: () => null },
  });
  vm.runInContext(configSource(options), context);
  vm.runInContext(read('bpads.js'), context);
  await new Promise(r => setTimeout(r, 20));
  return { config: window.GRIDSHIFT_CONFIG, bridge: window.BPAdsBridge, calls,
    of: type => calls.filter(c => c[0] === type).map(c => c[1]) };
}

test('test build uses only Google test units, even when live units are filled in', async () => {
  const app = await launch({ release: false, rewarded: REWARDED, interstitial: INTERSTITIAL });
  assert.match(app.config.label, /Internal test/);
  for (const type of ['rewarded', 'interstitial']) {
    assert.strictEqual(app.of(type).length, 1);
    assert.ok(app.of(type)[0].adId.startsWith(GOOGLE_TEST));
    assert.strictEqual(app.of(type)[0].isTesting, true);
  }
  assert.match(app.bridge.privacyStatus(), /test ads/);
});

test('release build uses the live units with test mode off and no test wording', async () => {
  const app = await launch({ release: true, rewarded: REWARDED, interstitial: INTERSTITIAL });
  assert.doesNotMatch(app.config.label, /test/i);
  assert.strictEqual(app.of('rewarded')[0].adId, REWARDED);
  assert.strictEqual(app.of('interstitial')[0].adId, INTERSTITIAL);
  assert.ok(app.calls.every(([, o]) => !o.isTesting && !o.initializeForTesting));
  assert.doesNotMatch(app.bridge.privacyStatus(), /test/i);
});

test('release build keeps an ad type off when its unit is blank, malformed or a Google test unit', async () => {
  for (const bad of ['', 'ca-app-pub-123/456', GOOGLE_TEST + '1033173712']) {
    const app = await launch({ release: true, rewarded: REWARDED, interstitial: bad });
    assert.strictEqual(app.of('interstitial').length, 0);
    assert.strictEqual(app.bridge.isReady('interstitial'), false);
    assert.strictEqual(app.bridge.isReady('rewarded'), true);
  }
});

test('listed test phones are registered in a release build', async () => {
  const app = await launch({ release: true, rewarded: REWARDED, interstitial: INTERSTITIAL, devices: ['ABC'] });
  assert.strictEqual(app.of('initialize')[0].initializeForTesting, true);
  assert.deepStrictEqual([...app.of('initialize')[0].testingDevices], ['ABC']);
});

test('server-verified rewards request the live unit too', async () => {
  const app = await launch({ release: true, rewarded: REWARDED, interstitial: INTERSTITIAL }, { verification: true });
  assert.strictEqual(await app.bridge.showRewarded('double', 1), true);
  const verified = app.of('rewarded').find(o => o.ssv);
  assert.strictEqual(verified.adId, REWARDED);
  assert.strictEqual(verified.isTesting, false);
});
