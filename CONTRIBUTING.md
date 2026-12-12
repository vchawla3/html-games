# Contributing

## The mandate

This repository holds small games for **learning and practicing** casino games such as blackjack. They are played from the GitHub Pages site and must stay simple, private and calm to use. Every game in the repository follows these rules, and pull requests that break them are not merged.

1. **One self-contained file.** A game is `<game>/index.html` with all of its HTML, CSS and JavaScript inline. Nothing is loaded from anywhere else: no scripts, stylesheets, fonts, images, sounds or data files. Draw with CSS, inline SVG, Unicode or `data:` URLs. Source and build steps may live in `<game>/src/`, but the build must produce that one file.
2. **No network.** Once the page has loaded it makes no requests at all: no CDNs, web fonts, APIs, leaderboards, update checks or "phone home". The game works offline and from a saved copy of the file. Every page carries the standard Content-Security-Policy tag, so the browser itself blocks any request:
   ```html
   <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
   <link rel="icon" href="data:,">
   ```
3. **Nothing disruptive.** No ads or sponsored content, no analytics or tracking, no cookies, no pop-ups or new windows, no `alert` / `confirm` / `prompt` dialogs, no notifications, no autoplaying sound, no nags, timers or streak pressure designed to keep people playing, and no links to real-money gambling. Money in the games is play money.
4. **It teaches.** Wherever a decision has a best answer, the game offers an **Optimal?** button that shows the best move and why, and grades every decision the player makes (optimal or not, with the reason). Hinted decisions are not counted against the player. Where no single optimal play exists, the game says what its advice is based on (for example, hold'em's coach compares equity with pot odds).
5. **It is tested.** See [Tests](#tests) below. CI runs every suite on every pull request.
6. **Data stays on the device.** Settings, balance and stats may be saved in `localStorage` only, and the game must still work when storage is blocked.
7. **It works on phones and desktops.** Touch targets of at least 44px, no sideways scrolling at 360px wide, and the main buttons visible without scrolling.

### How the mandate is enforced

| Check | Where | What it catches |
| --- | --- | --- |
| Static policy | `tests/policy.test.js` | extra deployable files, external URLs, `<script src>`, `<link>`, `fetch`, sockets, workers, `alert`, cookies, ad and tracker code, a missing CSP tag, a game without tests, a game missing from the landing page or README |
| Content-Security-Policy | every page | the browser refuses any request the page tries to make |
| Browser run | `tests/browser.test.js` | any request besides the page itself, console errors (including CSP violations), a failing `?test`, layouts that overflow a phone |
| Deploy | `.github/workflows/pages.yml` | only `*.html` files are published; `src/` and `tests/` never are |

## Tests

Each game ships with:

- **`<game>/tests/*.test.js`**, run with Node's built-in test runner. Cover the rules and payouts exactly, the strategy or coaching engine (prove it against an exhaustive or exact calculation where one exists), money conservation over a long simulated session, grading, hints and saved state.
- **A `?test` self-test** in the page (`selfTest()`), so anyone can check the logic in their own browser.
- **`?seed=<anything>`** for reproducible shuffles and rolls.
- **A browser test** in `tests/browser.test.js` that plays the game through its real buttons.

To make that possible, keep game logic in pure functions with no DOM access, expose them on one global (for example `globalThis.CRAPS`) with a `headless()` that turns off animation delays, and only call `boot()` when `typeof document !== 'undefined'`. `tests/helpers/load-game.js` loads a game's inline script into Node.

Run everything:

```
npm ci
npx playwright install chromium   # once, for the browser tests
npm test
```

Or one part at a time: `npm run test:policy`, `npm run test:games`, `npm run test:browser`, or a single game with `node --test craps/tests/*.test.js`.

## Adding a game

1. Create `<game>/index.html` following the rules above. Copy the structure of an existing game: the status bar, the **Optimal?** hint row, the stats and settings sheets, the self-test.
2. Add `<game>/tests/<game>.test.js`, and a test for it in `tests/browser.test.js`.
3. Add a card for it to the root `index.html` and a row to the table in `README.md`.
4. Run `npm test`, then open a pull request. It deploys when merged to `main`.
