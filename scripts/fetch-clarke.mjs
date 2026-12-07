// Reads GenLayer Testnet Clarke (chain 4221) staking state and writes site/data/clarke.json.
// Read-only: no keys, no transactions. Run: node scripts/fetch-clarke.mjs
import { createPublicClient, http, formatEther, parseAbiItem } from 'viem';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../site/js/estimates.js';

const here = dirname(fileURLToPath(import.meta.url));
const STAKING = '0x711d111510Af2Bb35c3929b709677a1E9f8ffce2';
const CONSENSUS_MAIN = '0xa44222E0beDaB12329557499ae6E555b1c9D02ee';
const RPC = process.env.CLARKE_RPC || 'https://rpc.testnet-chain.genlayer.com/';
const OUT = process.env.OUT || join(here, '..', 'site', 'data', 'clarke.json');
const LOG_CHUNK = 100000n;

const stakingAbi = JSON.parse(readFileSync(join(here, '..', 'site', 'abi', 'staking.json'), 'utf8'));
const walletAbi = JSON.parse(readFileSync(join(here, '..', 'site', 'abi', 'validator-wallet.json'), 'utf8'));
const client = createPublicClient({ transport: http(RPC, { retryCount: 6, retryDelay: 2500, timeout: 30000 }) });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gen = (x) => Number(formatEther(x ?? 0n));
async function call(fn, args = [], address = STAKING, abi = stakingAbi) {
  for (let i = 0; ; i++) {
    try {
      return await client.readContract({ address, abi, functionName: fn, args });
    } catch (e) {
      if (i >= 5) throw e;
      await sleep(2000 * (i + 1));
    }
  }
}

async function logs(event, latest) {
  const ev = parseAbiItem(event);
  const all = [];
  for (let s = 0n; s <= latest; s += LOG_CHUNK) {
    const e = s + LOG_CHUNK - 1n > latest ? latest : s + LOG_CHUNK - 1n;
    for (let i = 0; ; i++) {
      try { all.push(...(await client.getLogs({ address: STAKING, event: ev, fromBlock: s, toBlock: e }))); break; }
      catch (err) { if (i >= 5) throw err; await sleep(2500 * (i + 1)); }
    }
  }
  return all;
}

const blockTs = new Map();
async function tsOf(bn) {
  if (!blockTs.has(bn)) { blockTs.set(bn, Number((await client.getBlock({ blockNumber: bn })).timestamp)); await sleep(60); }
  return blockTs.get(bn);
}

async function main() {
  const latestBlock = await client.getBlockNumber();
  const latest = await client.getBlock({ blockNumber: latestBlock });
  const nowS = Number(latest.timestamp);

  const [epoch, finalized, activeCount, epochMin, epochZeroMin, epochOdd, epochEven, vMin, dMin, joinedCount] = [
    await call('epoch'), await call('finalized'), await call('selectableValidatorsCount'), await call('epochMinDuration'),
    await call('epochZeroMinDuration'), await call('epochOdd'), await call('epochEven'), await call('validatorMinStake'),
    await call('delegatorMinStake'), await call('validatorsJoinedCount'),
  ];
  const ep = epoch % 2n === 0n ? epochEven : epochOdd;
  const epochStart = Number(ep[0]);
  const minDur = Number(epoch === 0n ? epochZeroMin : epochMin);
  const line = gen(vMin);

  const addrs = [];
  for (let s = 0n; s < joinedCount; s += 64n) {
    const page = await call('getValidatorsJoined', [s, 64n]);
    if (!page.length) break;
    addrs.push(...page);
  }
  const validators = [...new Set(addrs.filter((a) => !/^0x0{40}$/i.test(a)).map((a) => a.toLowerCase()))];

  // Self-stake history from events (for the points estimate)
  const joins = await logs('event ValidatorJoin(address operator,address validator,uint256 amount)', latestBlock);
  const deps = await logs('event ValidatorDeposit(address validator,uint256 amount)', latestBlock);
  const exits = await logs('event ValidatorExit(address validator,uint256 amount)', latestBlock);
  const hist = new Map();
  const push = (v, k, item) => { v = v.toLowerCase(); if (!hist.has(v)) hist.set(v, { joins: [], deposits: [], exits: 0 }); hist.get(v)[k].push(item); };
  for (const l of joins) push(l.args.validator, 'joins', { amount: gen(l.args.amount), block: l.blockNumber, tx: l.transactionHash });
  for (const l of deps) push(l.args.validator, 'deposits', { amount: gen(l.args.amount), block: l.blockNumber, tx: l.transactionHash });
  for (const l of exits) { const v = l.args.validator.toLowerCase(); if (!hist.has(v)) hist.set(v, { joins: [], deposits: [], exits: 0 }); hist.get(v).exits++; }

  const rows = [];
  for (const a of validators) {
    const view = await call('validatorView', [a]);
    const banned = await call('isValidatorBanned', [a]).catch(() => false);
    let identity = null;
    try { identity = await call('getIdentity', [], a, walletAbi); } catch { /* wallet without identity */ }
    let delegators = null;
    try { delegators = Number(await call('validatorDelegatorCount', [a])); } catch { /* optional */ }
    const v = { vStake: gen(view.vStake), vDeposit: gen(view.vDeposit), vWithdrawal: gen(view.vWithdrawal), dStake: gen(view.dStake) };
    const self = E.selfStake(v);
    const h = hist.get(a) || { joins: [], deposits: [], exits: 0 };
    const events = [...h.joins, ...h.deposits];
    // ValidatorJoin and ValidatorDeposit may both fire for the join tx; count each tx once (largest amount).
    const byTx = new Map();
    for (const e of events) { const p = byTx.get(e.tx); if (!p || e.amount > p.amount) byTx.set(e.tx, e); }
    const deposits = [];
    for (const e of byTx.values()) deposits.push({ amount: e.amount, timestamp: await tsOf(e.block) });
    deposits.sort((x, y) => x.timestamp - y.timestamp);
    const joinedAt = h.joins.length ? await tsOf(h.joins[0].block) : (deposits[0]?.timestamp ?? null);
    const points = E.estPoints(deposits, self, nowS);
    rows.push({
      address: a,
      moniker: identity?.moniker || '',
      twitter: identity?.twitter || '',
      website: identity?.website || '',
      ...v,
      self,
      delegated: v.dStake,
      delegators,
      banned: Boolean(banned),
      ePrimed: Number(view.ePrimed),
      joinedAt,
      daysSinceJoin: E.daysSince(joinedAt, nowS),
      selfDeposits: deposits,
      exitEvents: h.exits,
      points,
      pointsPerDay: E.pointsPerDay(self),
    });
    await sleep(80);
  }

  const { rows: shared, poolPoints } = E.assignShares(rows, line);
  shared.sort((x, y) => y.self - x.self || y.points - x.points);
  const totals = {
    validators: shared.length,
    selfStake: shared.reduce((s, r) => s + r.self, 0),
    delegated: shared.reduce((s, r) => s + r.delegated, 0),
    atOrAboveLine: shared.filter((r) => r.self >= line).length,
    fullSeatsBackable: shared.reduce((s, r) => s + E.fullSeats(r.self, line), 0),
    drawPool: shared.filter((r) => r.pool === 'draw').length,
    banned: shared.filter((r) => r.banned).length,
    estPointsTotal: shared.reduce((s, r) => s + r.points, 0),
    poolPoints,
  };

  const data = {
    generatedAt: new Date().toISOString(),
    chain: { id: 4221, name: 'GenLayer Testnet Clarke', rpc: RPC, explorer: 'https://scan.testnet-chain.genlayer.com' },
    contracts: { staking: STAKING, consensusMain: CONSENSUS_MAIN },
    block: { number: Number(latestBlock), timestamp: nowS },
    epoch: {
      current: Number(epoch), finalized: Number(finalized), activeValidators: Number(activeCount),
      start: epochStart, minDurationS: minDur, nextEpochEarliest: epochStart + minDur,
      weight: ep[3].toString(), slashedGen: gen(ep[10]),
    },
    params: { validatorMinStake: line, delegatorMinStake: gen(dMin), pointsPerGenPerDay: E.POINTS_PER_GEN_PER_DAY, delegationUptimeDays: E.DELEGATION_UPTIME_DAYS },
    totals,
    validators: shared,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(data, null, 1));
  console.log(`wrote ${OUT}: ${shared.length} validators, epoch ${data.epoch.current}, ${totals.atOrAboveLine} at/above ${line} GEN`);
}

main().catch((e) => { console.error(e); process.exit(1); });
