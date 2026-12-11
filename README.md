# html-games

Small browser games, published with GitHub Pages at https://vchawla3.github.io/html-games/

| Game | Play | Folder |
| --- | --- | --- |
| Blackjack Trainer | [play](https://vchawla3.github.io/html-games/blackjack/) · [self-test](https://vchawla3.github.io/html-games/blackjack/?test) | `blackjack/` |

## Layout

```
index.html                  landing page that links to every game
.nojekyll                   serve files as-is
.github/workflows/pages.yml runs tests on every PR, deploys main to Pages
blackjack/
  index.html                built game (generated, do not edit by hand)
  build.py                  embeds src/strategy.json into src/trainer.html
  src/trainer.html          game source
  src/strategy.json         basic strategy charts (S17 and H17)
  tests/sim.js              self-test plus 80,000 simulated rounds
```

Only the playable files are deployed; `src/`, `tests/` and `*.py` stay in the repo.

## Blackjack Trainer

Edit `blackjack/src/`, then rebuild and test:

```
python3 blackjack/build.py
node blackjack/tests/sim.js
```

CI fails if `blackjack/index.html` was not rebuilt after a source change. Append `?test` to the page URL to run the resolver self-test in the browser, or `?seed=123` for reproducible shuffles.

## Adding a game

1. Put it in its own folder with an `index.html` (for example `poker/index.html`).
2. Add a card for it in the root `index.html` and a row in the table above.
3. If it has tests, add a step for them to `.github/workflows/pages.yml`.
4. Open a PR; it deploys when merged to `main`.

## One-time Pages setup

Settings → Pages → Build and deployment → Source: **GitHub Actions**.
