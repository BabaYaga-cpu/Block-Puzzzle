# Tests

    node --test tests/ads-config.test.js   # test and live ad settings
    node --test tests/game.test.js         # plays the real game
    node --test tests/tricks.test.js       # vines, locks, fuses and bosses
    node --test tests/battle.test.js       # plays battles against the computer
    API_BASE=http://127.0.0.1:8080 node --test tests/online.test.js   # two phones, needs the game server on this computer

`game.test.js`, `tricks.test.js` and `battle.test.js` need Playwright (`npm install --no-save playwright`, then
`npx playwright install chromium`). They open the game in Chromium with a pretend server, so
nothing reaches the live one. To run them on another copy of the game, set `GAME_DIR` to its folder.

Not covered: a real phone, real Google Play purchases, and real ads.
