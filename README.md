# GenLayer Clarke Seat Tracker

**Live:** https://kashyapjii.github.io/genlayer-clarke-seat-tracker/

A free, open-source dashboard for **pre-mainnet seat economics on GenLayer Testnet Clarke** (chain id 4221).
Explorers and node dashboards show *whether* a validator is up. This page answers a different question:
**where does each Clarke validator stand against the 42,000 GEN seat line, and how do the Staking Points stack up?**

- Every joined Clarke validator: moniker, self-stake, delegated stake, % to the 42k line, gap, days since join
- **Estimated** Staking Points per day and to date, and **estimated** share of the full-seat pool or the below-42k draw pool
- Network totals: total self-stake, total delegated, how many validators are at/above 42k, full seats backable, draw-pool size
- Current epoch and a live countdown to the earliest start of the next epoch
- Self-stake distribution chart
- Address / moniker search; a full validator address is also read **live** from the chain in your browser
- `?me=0x…` in the URL highlights a row

Read-only: no wallet, no keys, no transactions.

## How it stays live (no server)

| Part | How |
|---|---|
| Full validator table | `.github/workflows/pages.yml` runs **hourly** (GitHub Actions cron), executes `scripts/fetch-clarke.mjs` (viem, read-only `eth_call` + `eth_getLogs` against `https://rpc.testnet-chain.genlayer.com/`), writes `site/data/clarke.json` and deploys `site/` to GitHub Pages. If the public RPC rate-limits, the last committed snapshot is deployed instead. |
| Epoch, block, countdown, address lookup | Read **client-side** from the Clarke RPC (CORS-open) with viem, refreshed every 60 s. viem is a self-hosted esbuild bundle (`site/js/vendor/viem.min.js`, rebuild with `npm run build:viem`) with a jsDelivr CDN fallback. Calls are JSON-RPC batched to stay under the public RPC rate limit. |

A cron snapshot is used for the table because reading ~85 validators × 4 calls from every visitor's browser would hit the public RPC's rate limit.

## Chain sources

- Staking contract `0x711d111510Af2Bb35c3929b709677a1E9f8ffce2` — `validatorsJoinedCount`, `getValidatorsJoined`, `validatorView`, `isValidatorBanned`, `validatorDelegatorCount`, `epoch`, `epochEven/epochOdd`, `epochZeroMinDuration`, `epochMinDuration`, `validatorMinStake`, `delegatorMinStake`, `selectableValidatorsCount`; events `ValidatorJoin`, `ValidatorDeposit`, `ValidatorExit`
- Each validator wallet's `getIdentity()` for the moniker
- Consensus main contract `0xa44222E0beDaB12329557499ae6E555b1c9D02ee` (linked for reference)
- ABIs in `site/abi/` are the subset used, taken from the official `genlayer` CLI (`STAKING_ABI`, `VALIDATOR_WALLET_ABI`)
- Explorer: https://scan.testnet-chain.genlayer.com

## Rules used

From GenLayer's article *"GenLayer's Testnet Clarke and Pre-Mainnet Staking"* (2026-11-26, https://x.com/GenLayer/article/2125984521577193484) and https://docs.genlayer.com/understand-genlayer-protocol/core-concepts/optimistic-democracy/staking:

- A full seat needs **42,000 GEN self-stake** per seat (the page reads the live value from `validatorMinStake()`).
- **1 Staking Point per GEN per day** staked. Seats in the program are split by share of points.
- Participants **below 42k** enter a smaller **random draw weighted by Staking Points**.
- Foundation delegation for a seat activates after **30 days of running a Clarke node** (N nodes for N seats).
- This tracker counts **self-stake only**; delegated GEN is displayed but never counted toward the line.

## Formulas (all outputs are estimates)

```
self      = vStake + vDeposit − vWithdrawal          (GEN, from validatorView)
pct       = min(100, self / 42000 × 100)
gap       = max(0, 42000 − self)
pts/day   = self × 1
points    ≈ Σ deposit_i × days_since_i × 1 × min(1, self / Σ deposit_i)
            deposit_i = ValidatorJoin / ValidatorDeposit amounts (one per tx), dated by block timestamp
pool      = self ≥ 42000 → full-seat pool ; 0 < self < 42000 → draw pool ; banned or 0 → none
share     = points / Σ points of validators in the same pool
countdown = epoch.start + (epoch 0 ? epochZeroMinDuration : epochMinDuration) − now
uptime*   = days since ValidatorJoin (upper-bound proxy, not measured uptime)
```

All formulas live in `site/js/estimates.js` and are unit-tested in `test/estimates.test.mjs`.

### Important caveat

Official Staking Points accrue on GEN staked in the **Pre-Mainnet Staking program from THE DAY**, and seats are split from a snapshot taken near mainnet. This page applies the same published rate to **Clarke testnet self-stake** since each validator's on-chain deposits, to show *relative position*. It is not an official leaderboard and does not predict who gets a seat.

## Run locally

```bash
npm ci
npm test                 # unit tests for the estimate formulas + snapshot shape
npm run fetch            # refresh site/data/clarke.json from the Clarke RPC (read-only)
npm run serve            # http://localhost:8080
```

## License

MIT — see `LICENSE`.
