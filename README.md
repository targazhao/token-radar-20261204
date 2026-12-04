# Token Radar — pre-token protocols ranked by implied value

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/targazhao/token-radar-20261204/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/targazhao/token-radar-20261204/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).

A program (`main.ts`, Node 22, standard library only) reads a sealed DefiLlama snapshot of 758
protocols and ranks the ones that record no token by what a token would be worth if the
protocol's record stayed as it is. It writes `board.json` (200 rows), a static dashboard, three
screenshots and `dossier.json`.

## The model (radar-2)

The implied value is calibrated from the snapshot itself, not from a flat multiple:

```
implied = TVL × category_multiple × growth × maturity × breadth
```

- **Category multiple**: the median market-cap / TVL of the live protocols in the same category,
  shrunk toward the global median with 4 pseudo-observations and winsorised to [0.05, 1.20].
- **Growth**: `1 + clamp(7-day TVL change, −50%, +100%) × 0.6`.
- **Maturity**: `0.6 + min(age in days, 1095) / 1095 × 0.4` — how long it has run with no token.
- **Breadth**: `0.85 + 0.15 × min(chains, 10) / 10`.

The board covers all 40 watchlist protocols plus the 160 pre-token protocols below the $50M
floor with the highest implied value. Live-token protocols are never ranked; they appear in the
dashboard's Live view at the market's own values, and their market-cap / TVL ratios are what
calibrate the multiples. Every row carries a 7-step farm plan with costs and times, derived from
the protocol's category, chains, TVL and age.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

The run is deterministic: same snapshot in, same bytes out, no network, no clock, no randomness.
