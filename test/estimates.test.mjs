import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as E from '../site/js/estimates.js';

const DAY = 86400;

test('self-stake counts pending deposits/withdrawals, never delegated stake', () => {
  assert.equal(E.selfStake({ vStake: 40000, vDeposit: 3000, vWithdrawal: 500, dStake: 99999 }), 42500);
  assert.equal(E.selfStake({ vStake: 0, vDeposit: 0, vWithdrawal: 10 }), 0);
});

test('percent and gap to the 42k line', () => {
  assert.equal(E.pctToLine(21000), 50);
  assert.equal(E.pctToLine(84000), 100);
  assert.equal(E.gapToLine(41000), 1000);
  assert.equal(E.gapToLine(50000), 0);
  assert.equal(E.fullSeats(84000), 2);
});

test('points follow 1 GEN x 1 day = 1 point (article example: 1,000 GEN for 30 days = 30,000)', () => {
  const now = 1_800_000_000;
  assert.equal(E.estPoints([{ amount: 1000, timestamp: now - 30 * DAY }], 1000, now), 30000);
  // staggered deposits
  const p = E.estPoints([{ amount: 100, timestamp: now - 10 * DAY }, { amount: 50, timestamp: now - 2 * DAY }], 150, now);
  assert.equal(p, 1100);
  // withdrawn stake scales points down
  assert.equal(E.estPoints([{ amount: 1000, timestamp: now - 10 * DAY }], 500, now), 5000);
  assert.equal(E.estPoints([], 1000, now), 0);
  assert.equal(E.projectPoints(100, 10, now, now + 5 * DAY), 150);
});

test('pools and shares', () => {
  const { rows, poolPoints } = E.assignShares([
    { address: 'a', self: 42000, points: 300, banned: false },
    { address: 'b', self: 50000, points: 100, banned: false },
    { address: 'c', self: 1000, points: 30, banned: false },
    { address: 'd', self: 3000, points: 90, banned: false },
    { address: 'e', self: 5000, points: 999, banned: true },
    { address: 'f', self: 0, points: 0, banned: false },
  ]);
  assert.deepEqual(poolPoints, { seat: 400, draw: 120 });
  const by = Object.fromEntries(rows.map((r) => [r.address, r]));
  assert.equal(by.a.pool, 'seat'); assert.equal(by.a.poolShare, 0.75);
  assert.equal(by.c.pool, 'draw'); assert.equal(by.c.poolShare, 0.25);
  assert.equal(by.e.pool, 'none'); assert.equal(by.f.pool, 'none');
});

test('epoch countdown', () => {
  assert.equal(E.secondsToNextEpoch(1000, 500, 1200), 300);
  assert.equal(E.secondsToNextEpoch(1000, 500, 2000), 0);
  assert.equal(E.formatCountdown(90061), '1d 01h 01m 01s');
});

test('committed snapshot is well-formed (if present)', () => {
  const p = new URL('../site/data/clarke.json', import.meta.url);
  if (!existsSync(p)) return;
  const d = JSON.parse(readFileSync(p, 'utf8'));
  assert.equal(d.chain.id, 4221);
  assert.ok(Array.isArray(d.validators));
  assert.equal(d.totals.validators, d.validators.length);
  for (const v of d.validators) {
    assert.match(v.address, /^0x[0-9a-f]{40}$/);
    assert.ok(v.self >= 0 && v.points >= 0);
    assert.ok(['seat', 'draw', 'none'].includes(v.pool));
  }
});
