# Tests

    node --test tests/ads-config.test.js   # test and live ad settings
    node --test tests/game.test.js         # plays the real game

`game.test.js` needs Playwright (`npm install --no-save playwright`, then
`npx playwright install chromium`). It opens the game in Chromium with a pretend server, so
nothing reaches the live one. To run it on another copy of the game, set `GAME_DIR` to its folder.

Not covered: a real phone, real Google Play purchases, and real ads.
