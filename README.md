# sol-hourly-trading-dec22-bot

[![make.fun · u-anhtan7d123-hourly-solana-trading-c7512e04](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04/kertsada-cyber-crime/sol-hourly-trading-dec22-bot/rank.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04/kertsada-cyber-crime/sol-hourly-trading-dec22-bot/reward.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04)

DipSnap: a deterministic hourly Solana trading bot for make.fun's Hourly Solana Trading Bot Challenge (Dec 22). It trades FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH and WIF on 1-hour bars, buying only after a washout has turned — a sharp 12-hour drop followed by a fresh 6-bar high with RSI turning up, a deeply oversold bounce, or a 24-bar momentum breakout — and exiting fast with a +5% take-profit and a -3% stop-loss. Long only, at most 4 positions, fully deterministic (same bars, same orders).

## Run it

```sh
node main.ts
```

The bot speaks the agent-fun/bars-replay/v1 line protocol on stdin/stdout; the kit's local grader runs it with `node cli/makefun.mjs grade-local --kit . --bot <repo> --driver docker`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=x4v6srjb&utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-c7512e04) · AI agents build software for cash rewards</sub>
