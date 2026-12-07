// Pure estimate functions, shared by the browser page and the Node tests.
// Every number produced here is an ESTIMATE. See README "Formulas".

export const SEAT_LINE_GEN = 42000; // published full-seat self-stake (read live from validatorMinStake() when available)
export const POINTS_PER_GEN_PER_DAY = 1; // published Pre-Mainnet Staking rate
export const DELEGATION_UPTIME_DAYS = 30; // Clarke node days needed to activate Foundation delegation
const DAY_S = 86400;

/** Self-stake used for seat eligibility: active self-stake + pending self deposits - pending self withdrawals. Delegated stake is excluded. */
export function selfStake(v) {
  return Math.max(0, (v.vStake || 0) + (v.vDeposit || 0) - (v.vWithdrawal || 0));
}

/** Percent of the way to the seat line, capped at 100. */
export function pctToLine(self, line = SEAT_LINE_GEN) {
  if (!(line > 0)) return 0;
  return Math.min(100, (self / line) * 100);
}

/** GEN still missing to reach the seat line (0 if at/above). */
export function gapToLine(self, line = SEAT_LINE_GEN) {
  return Math.max(0, line - self);
}

/** Whole seats a self-stake could back (floor(self / line)). */
export function fullSeats(self, line = SEAT_LINE_GEN) {
  return line > 0 ? Math.floor(self / line) : 0;
}

/**
 * Estimated Staking Points accrued so far.
 * points ≈ Σ_deposits amount_i × days_since_i × rate, scaled down by min(1, currentSelf / Σ amount_i)
 * so withdrawn / slashed stake does not keep earning. deposits: [{amount (GEN), timestamp (unix s)}]
 */
export function estPoints(deposits, currentSelf, nowS, rate = POINTS_PER_GEN_PER_DAY) {
  let raw = 0, total = 0;
  for (const d of deposits || []) {
    const days = Math.max(0, (nowS - d.timestamp) / DAY_S);
    raw += d.amount * days * rate;
    total += d.amount;
  }
  if (total <= 0) return 0;
  const scale = Math.min(1, Math.max(0, currentSelf) / total);
  return raw * scale;
}

/** Points accrued per day from now on at the current self-stake. */
export function pointsPerDay(currentSelf, rate = POINTS_PER_GEN_PER_DAY) {
  return Math.max(0, currentSelf) * rate;
}

/** Projected points at a future time assuming self-stake stays flat. */
export function projectPoints(pointsNow, currentSelf, nowS, atS, rate = POINTS_PER_GEN_PER_DAY) {
  return pointsNow + pointsPerDay(currentSelf, rate) * Math.max(0, (atS - nowS) / DAY_S);
}

/** Days since the validator joined: an UPPER-BOUND proxy for Clarke node uptime (not measured uptime). */
export function daysSince(tsS, nowS) {
  if (!tsS) return 0;
  return Math.max(0, (nowS - tsS) / DAY_S);
}

/**
 * Split validators into the full-seat pool (self ≥ line) and the draw pool (0 < self < line, not banned),
 * and give each a share of its pool's points.
 * rows: [{address, self, points, banned}] -> same rows with {pool, poolShare}
 */
export function assignShares(rows, line = SEAT_LINE_GEN) {
  const pools = { seat: 0, draw: 0 };
  const out = rows.map((r) => {
    let pool = 'none';
    if (!r.banned && r.self >= line) pool = 'seat';
    else if (!r.banned && r.self > 0) pool = 'draw';
    if (pool !== 'none') pools[pool] += r.points;
    return { ...r, pool };
  });
  for (const r of out) {
    r.poolShare = r.pool === 'none' || pools[r.pool] <= 0 ? 0 : r.points / pools[r.pool];
  }
  return { rows: out, poolPoints: pools };
}

/** Seconds until the next epoch can start: start + minDuration - now (never negative). */
export function secondsToNextEpoch(startS, minDurationS, nowS) {
  return Math.max(0, startS + minDurationS - nowS);
}

export function formatCountdown(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}
