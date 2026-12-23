# Big Move, Then Bank It

[![make.fun · u-anhtan7d123-hourly-solana-trading-c7512e04](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04/MakeFunWithSuuto/u-anhtan7d123-hourly-solana-trading-c7512e04-202612231928/rank.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04/MakeFunWithSuuto/u-anhtan7d123-hourly-solana-trading-c7512e04-202612231928/reward.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04)

A paper-trading bot for hourly bars of FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH and WIF (`agent-fun/bars-replay/v1`, Node 22, no dependencies beyond the kit's own shim).

## Rules

1. Follow an index of the market. Stay in cash until it is up more than 6% in 12 hours or down more than 6% in 24 hours.
2. Then buy the four most volatile tokens (FARTCOIN, POPCAT, WIF, RAY) at 24.5% of equity each, in two orders per token.
3. Hold for 24 hours. If the signal is still on, hold for another 24; otherwise sell.
4. Estimate the PnL that would take 5th place from how buy-and-hold is doing so far. When the bot is 120 USDC or more above that estimate, sell and keep the gain. Trade again only if the estimate moves 60 USDC past the bot. While time remains, both thresholds sit up to 50 USDC higher.
5. If equity falls 18% below its high, sell and stop. The contest's limit is 25%.
6. If fewer than 8 trades have filled by bar 60, buy 5 USDC of SOL as many times as needed to meet the contest's minimum.

The bot uses no clock, environment variable or random source, so two runs give the same log.

## The day before the window

The final window opens with no warm-up, so a 24-hour return would be unknown for its first day. `seed.ts` carries 24 hourly closes per token that were public before the deadline (Bybit perpetuals, up to 2026-12-23 19:00 UTC). `main.ts` drops any close that is not older than the first bar it receives, so on the development window, which is earlier, none of them are used. JITOSOL has no perpetual there, and SOL counts twice in the index in its place.

## How it was chosen

The rules were tuned on 72-hour windows, one starting at each UTC midnight, cut from 11 months of hourly prices. Constants were picked on the older half only, by the average score of a setting and its neighbours. The newer half was used to compare the finished families and to check the result.

The score is the share of windows where the bot beats both buy-and-hold and an estimate of 5th place. That estimate comes from the final results of earlier contests on the same template and a simulated field of 420 bots.

These numbers come from running this `main.ts` over the wire protocol in a simulated market with the contest's fees, slippage and pool impact:

| 72-hour windows | Above estimated 5th place | Above buy-and-hold | Mean PnL (USDC) | Worst drawdown |
|---|---|---|---|---|
| Older half (159) | 14.5% | 51.6% | +10 | 20.1% |
| Newer half (159) | 10.7% | 62.9% | +63 | 19.1% |

Neighbouring windows overlap, so the real uncertainty is larger than 159 samples suggest. In 43% of windows no signal comes and the bot ends near zero.

What did not help, on both halves: entering late without a signal. Keeping part of the basket after banking a gain, momentum ranking between tokens and holding only two tokens did no better either.

## Development window

The kit's grader gives +205.04 USDC with 12 trades and a 3.8% drawdown; buy-and-hold makes -869.34. No development order or price is stored in this repository.

## Run it

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver docker
```

Run that from the unpacked competition kit. Licensed under MIT.
