# html-games

Single-file HTML games for learning and practicing blackjack, baccarat, craps, roulette and poker, deployed to GitHub Pages.

Read CONTRIBUTING.md before changing anything. Its mandate is not optional:

- Each game is one self-contained `<game>/index.html`: no external scripts, styles, fonts, images or data, and no network requests of any kind after load. Keep the standard Content-Security-Policy meta tag.
- No ads, tracking, cookies, pop-ups or `alert`/`confirm`/`prompt` dialogs. Play money only.
- Every game has an Optimal? hint and grades decisions, a `?test` self-test, `?seed=` support, and a test suite in `<game>/tests/`.
- Keep game logic in pure functions exposed on one global with `headless()`, and boot only when `document` exists, so tests can load it in Node.

Run `npm test` before committing (`npx playwright install chromium` once for the browser tests). `blackjack/index.html` is generated: edit `blackjack/src/` and run `python3 blackjack/build.py`.
