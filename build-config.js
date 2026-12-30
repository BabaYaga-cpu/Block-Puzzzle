/* GridShift build settings. This is the only file to edit for test/release and ads.
 *
 * release: false  Google's test ads, and "Internal test" shown in Settings.
 * release: true   The live ad units below, and no test label.
 *                 A live unit that is blank or malformed keeps that ad type off.
 */
(function () {
  'use strict';
  var release = false;
  var version = '1.0.32', code = 33; // Keep equal to the Android versionName and versionCode.

  // From AdMob > Apps > GridShift > Ad units. These IDs are public, not secret.
  var LIVE_UNITS = {
    rewarded: 'ca-app-pub-5271941408411418/6199789836',      // rewarded_main
    interstitial: 'ca-app-pub-5271941408411418/9292821641'   // Break Ad
  };

  // Google sign-in: the ID of the OAuth client of type "Web application" (public, not secret).
  // Blank hides the sign-in button. The server needs the same ID in Auth__Google__ClientId.
  var GOOGLE_CLIENT_ID = '';

  // Your own phones: they get test ads even in a release build, so you never
  // tap a live ad. The ID is printed in the Android log on the first ad request.
  var TEST_DEVICES = [];

  // Google's public test units. Do not change.
  var TEST_UNITS = {
    rewarded: 'ca-app-pub-3940256099942544/5224354917',
    interstitial: 'ca-app-pub-3940256099942544/1033173712'
  };

  function liveUnit(id) {
    var valid = /^ca-app-pub-\d{16}\/\d{10}$/.test(id) && id.indexOf('ca-app-pub-3940256099942544/') !== 0;
    if (!valid) console.warn('GridShift: a live ad unit is missing or invalid, so that ad type is off.');
    return valid ? id : '';
  }

  window.GRIDSHIFT_CONFIG = {
    release: release,
    label: version + ' (' + code + ')' + (release ? '' : ' · Internal test'),
    googleClientId: GOOGLE_CLIENT_ID,
    ads: {
      testing: !release,
      units: release
        ? { rewarded: liveUnit(LIVE_UNITS.rewarded), interstitial: liveUnit(LIVE_UNITS.interstitial) }
        : TEST_UNITS,
      testDevices: TEST_DEVICES
    }
  };
})();
