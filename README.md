# html-games

Small browser games for learning and practicing blackjack, baccarat, craps, roulette and poker, published with GitHub Pages at https://vchawla3.github.io/html-games/

Every game grades your decisions and has an **Optimal?** button that shows the best move and why. Each one is a single HTML file with no ads, no tracking and no network access, so it also works offline, or as a copy saved to your device. Play money only. These rules are the repository's mandate; see [CONTRIBUTING.md](CONTRIBUTING.md).

| Game | What it teaches | Play | Folder |
| --- | --- | --- | --- |
| Blackjack Trainer | Basic strategy (S17 and H17, 4 to 8 decks, late surrender optional), graded on every decision | [play](https://vchawla3.github.io/html-games/blackjack/) · [self-test](https://vchawla3.github.io/html-games/blackjack/?test) | `blackjack/` |
| Three Card Poker Trainer | When to play or fold (Q-6-4), with the exact expected value of both choices | [play](https://vchawla3.github.io/html-games/three-card-poker/) · [self-test](https://vchawla3.github.io/html-games/three-card-poker/?test) | `three-card-poker/` |
| Baccarat Trainer | The lowest-edge bet for the table's rules (6 or 8 decks, commission or not, Tie 8:1 or 9:1) and the third-card drawing rules | [play](https://vchawla3.github.io/html-games/baccarat/) · [self-test](https://vchawla3.github.io/html-games/baccarat/?test) | `baccarat/` |
| Craps Trainer | The layout, payouts and house edge of every bet; line bets with full odds | [play](https://vchawla3.github.io/html-games/craps/) · [self-test](https://vchawla3.github.io/html-games/craps/?test) | `craps/` |
| Roulette Trainer | Single- and double-zero roulette: every bet's payout, odds and house edge, la partage, and the gambler's fallacy | [play](https://vchawla3.github.io/html-games/roulette/) · [self-test](https://vchawla3.github.io/html-games/roulette/?test) | `roulette/` |
| Texas Hold'em Trainer | No-limit hold'em against 1 to 5 computer players, coached on position, equity and pot odds | [play](https://vchawla3.github.io/html-games/holdem/) · [self-test](https://vchawla3.github.io/html-games/holdem/?test) | `holdem/` |

Append `?test` to any game's URL to run its self-test in your browser, or `?seed=anything` for reproducible deals and rolls.

## How each game coaches

- **Blackjack**: every decision is checked against the embedded basic-strategy chart for the chosen rules, including its fallbacks (double if allowed, otherwise hit, and so on). Insurance is always declined. The table defaults to the dealer hitting soft 17 with no surrender; both can be changed in Settings. After every decision, **Why?** gives a short reason the optimal play is right and a link to that hand's full analysis on [bjtheorem.com](https://bjtheorem.com/hands), which opens in a new tab: one page per hand and upcard for hard 9 to 16, one page per hand for soft hands and pairs, and the site's hand index where it has no page. The site's pages lead with the play for a dealer who stands on soft 17 without surrender; where that differs from the trainer's play for your table, the panel says so.
- **Three Card Poker**: the coach computes the exact expected value of Play and Fold over all 18,424 dealer hands for your cards. The tests prove this always agrees with the Q-6-4 rule and gives the published 3.37% house edge.
- **Baccarat**: the player never makes a playing decision, so the coach grades two things. Each bet is graded by its exact house edge, computed in the page by enumerating every way the shoe can deal a hand: Banker is best with a 5% commission, Player is best at a no-commission table. With "Call the third-card draws" on, you also say whether Player and Banker draw, graded against the drawing chart. The tests prove the drawing rules against the printed chart and the edges against the published figures (Banker 1.06%, Player 1.24%, Tie 14.36% with 8 decks).
- **Craps**: each bet you place is graded by its house edge. Pass, Don't Pass, Come, Don't Come and odds are optimal; everything else costs more. The hint tells you what to bet next, such as how much odds you can still take. The tests compute every bet's edge exactly through the game's own payout code.
- **Roulette**: each bet is graded by its house edge against the cheapest bet on the table. On a single-zero wheel every bet costs 2.70%, so all are optimal and the coach explains the trade-off in swing; with la partage only even-money bets (1.35%) are optimal; on a double-zero wheel the top line (7.89%) is the one to avoid. Betting on a colour after a streak gets a note on the gambler's fallacy. The tests check every bet's edge by running each pocket through the game's own payout code.
- **Texas Hold'em**: there is no single optimal strategy against unknown opponents, so the coach says what it uses. Preflop, it uses a position-based chart over a ranking of all 169 starting hands; after the flop, it compares your equity (by simulation against the hands each opponent likely holds, given their preflop action) with the pot odds. Close spots accept either choice.

## Layout

```
index.html                  landing page that links to every game
.nojekyll                   serve files as-is
CONTRIBUTING.md             the mandate, testing rules and how to add a game
design/mockups.html         design mockups of the blackjack feedback panel (not deployed)
scripts/
  verify-links.js           checks every blackjack hand's bjtheorem.com link (needs the network)
  check-notes.js            checks every blackjack explanation against the recommended play
  compare-strategy.js       compares the trainer's chart and each linked page's answer with bjtheorem.com
  dealer-odds.js            dealer outcome odds by upcard, behind the figures in the explanations
  link-results/             kept inputs: site.json (builds blackjack/src/links.json), page-answers.json, strategy-compare.json; other check output is git-ignored
package.json                test scripts; Playwright for the browser tests
.github/workflows/pages.yml runs every test on each PR, deploys main to Pages
tests/
  policy.test.js            static checks of the mandate for every page
  browser.test.js           every page in Chromium: no requests, no errors, playable
  helpers/load-game.js      loads a game's inline script into Node for unit tests
blackjack/
  index.html                built game (generated, do not edit by hand)
  build.py                  embeds src/strategy.json, notes.json and links.json into src/trainer.html
  src/                      game source, basic-strategy charts, explanations and verified links
  tests/                    payout tests, plus sim.js: self-test and 80,000 simulated rounds
three-card-poker/
  index.html                the game
  tests/                    ranking, payouts, exhaustive strategy proof, simulation
baccarat/
  index.html                the game
  tests/                    drawing chart, exact odds and edges, payouts, grading, simulation
craps/
  index.html                the game
  tests/                    exact house edge of every bet, rule scenarios, coaching, simulation
roulette/
  index.html                the game
  tests/                    bet catalogue, exact edge of every bet, two-tap inside bets, coaching, simulation
holdem/
  index.html                the game
  tests/                    evaluator, equity, side pots, betting rules, coach, simulated sessions
```

Only the `*.html` files are deployed, and not those in `design/`; `src/`, `tests/`, `scripts/` and everything else stay in the repo.

## Running the tests

```
npm ci
npx playwright install chromium   # once, for the browser tests
npm test
```

`npm run test:policy`, `npm run test:games` and `npm run test:browser` run one part each. `npm run links:check` requests every blackjack link the built game produces and checks the page is that hand (it needs network access to bjtheorem.com, so CI doesn't run it). Blackjack is built from `blackjack/src/`: after editing it, run `python3 blackjack/build.py`; CI fails if `blackjack/index.html` is out of date.

## Adding a game

See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-game). In short: one `index.html` in its own folder that follows the mandate, a test suite in `<game>/tests/`, a browser test, a card on the landing page and a row in the table above.

## One-time Pages setup

Settings → Pages → Build and deployment → Source: **GitHub Actions**.
