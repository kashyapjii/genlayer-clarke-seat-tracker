import * as E from './estimates.js';

const STAKING = '0x711d111510Af2Bb35c3929b709677a1E9f8ffce2';
const CONSENSUS_MAIN = '0xa44222E0beDaB12329557499ae6E555b1c9D02ee';
const RPC = 'https://rpc.testnet-chain.genlayer.com/';
const EXPLORER = 'https://scan.testnet-chain.genlayer.com';
const HIGHLIGHT = (new URLSearchParams(location.search).get('me') || '').toLowerCase();

const $ = (s) => document.querySelector(s);
const fmt = (n, d = 0) => (n ?? 0).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const fmtPct = (x, d = 2) => `${fmt(x, d)}%`;
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let data = null;
let rows = [];
let sortKey = 'self', sortDir = -1;
let nextEpochAt = null; // unix seconds
let live = null; // { client, stakingAbi, walletAbi, viem }
let liveError = '';

function setStatus(text, ok) { const el = $('#status'); el.textContent = text; el.classList.toggle('live', !!ok); }

async function loadSnapshot() {
  const res = await fetch(`./data/clarke.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`snapshot HTTP ${res.status}`);
  data = await res.json();
  const line = data.params.validatorMinStake;
  rows = data.validators.map((r, i) => ({ ...r, pct: E.pctToLine(r.self, line), rank: i + 1 }));
  nextEpochAt = data.epoch.nextEpochEarliest;
  renderKpis();
  renderEpoch(data.epoch, data.block);
  renderDist();
  renderTable();
  const age = Math.round((Date.now() - Date.parse(data.generatedAt)) / 60000);
  setStatus(`Snapshot ${age} min old · block ${fmt(data.block.number)}`, false);
}

function renderKpis() {
  const t = data.totals, line = data.params.validatorMinStake;
  const k = [
    ['Validators joined', fmt(t.validators)],
    ['Total self-stake (GEN)', fmt(t.selfStake)],
    ['Total delegated (GEN)', fmt(t.delegated)],
    [`At / above ${fmt(line)} GEN`, `${fmt(t.atOrAboveLine)} <span class="muted small">of ${fmt(t.validators)}</span>`, true],
    ['Below the line (draw pool)', fmt(t.drawPool)],
    ['Full seats backable by self-stake', fmt(t.fullSeatsBackable)],
    ['Est. points, all validators', fmt(t.estPointsTotal)],
    ['Active validators (consensus)', fmt(data.epoch.activeValidators)],
  ];
  $('#kpis').innerHTML = k.map(([l, v, hl]) => `<div class="kpi${hl ? ' hl' : ''}"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
}

function renderEpoch(ep, block) {
  $('#epochNum').textContent = ep.current;
  const started = new Date(ep.start * 1000);
  $('#epochMeta').innerHTML = `Started ${started.toLocaleString()} · min duration ${fmt(ep.minDurationS / 3600)} h · finalized ${ep.finalized} · active set ${fmt(ep.activeValidators)} · block ${fmt(block.number)}`;
  $('#epochNote').textContent = ep.current === 0 ? 'Clarke is still in epoch 0: no validator is in the active consensus set yet, so an active set of 0 is expected until the first epoch advance.' : '';
  $('#nextAt').textContent = `Earliest start (estimate: start + min duration): ${new Date(nextEpochAt * 1000).toLocaleString()}`;
}

function tick() {
  if (!nextEpochAt) return;
  const s = E.secondsToNextEpoch(nextEpochAt, 0, Date.now() / 1000);
  $('#countdown').textContent = s > 0 ? E.formatCountdown(s) : 'any moment (needs an advance tx)';
}

function renderDist() {
  const line = data.params.validatorMinStake;
  const buckets = [
    ['0 GEN', (r) => r.self <= 0],
    ['< 1k', (r) => r.self > 0 && r.self < 1000],
    ['1k – 10k', (r) => r.self >= 1000 && r.self < 10000],
    ['10k – 30k', (r) => r.self >= 10000 && r.self < 30000],
    [`30k – ${fmt(line / 1000)}k`, (r) => r.self >= 30000 && r.self < line],
    [`≥ ${fmt(line / 1000)}k (full seat)`, (r) => r.self >= line, true],
  ];
  const max = Math.max(1, ...buckets.map(([, f]) => rows.filter(f).length));
  $('#dist').innerHTML = buckets.map(([l, f, isLine]) => {
    const n = rows.filter(f).length;
    return `<div class="bar${isLine ? ' line' : ''}"><span>${l}</span><div class="track"><div class="fill" style="width:${(n / max) * 100}%"></div></div><b>${n}</b></div>`;
  }).join('');
}

function matches(r, q) {
  if (!q) return true;
  return r.address.includes(q) || (r.moniker || '').toLowerCase().includes(q);
}

function renderTable() {
  const q = $('#q').value.trim().toLowerCase();
  const pool = $('#pool').value;
  const list = rows.filter((r) => matches(r, q) && (pool === 'all' || r.pool === pool));
  list.sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    if (typeof x === 'string') return sortDir * x.localeCompare(y);
    return sortDir * ((x ?? 0) - (y ?? 0));
  });
  const tb = $('#tbl tbody');
  tb.innerHTML = list.map((r) => {
    const tag = r.banned ? '<span class="tag bad">banned</span>' : r.pool === 'seat' ? '<span class="tag seat">full seat</span>' : r.pool === 'draw' ? '<span class="tag draw">draw</span>' : '<span class="tag">no stake</span>';
    const name = r.moniker ? esc(r.moniker) : '<span class="muted">(no moniker)</span>';
    return `<tr class="${r.address === HIGHLIGHT ? 'me' : ''}">
      <td>${r.rank}</td>
      <td>${name}${tag}<br><a class="addr" href="${EXPLORER}/address/${r.address}" target="_blank" rel="noopener">${short(r.address)}</a></td>
      <td class="num">${fmt(r.self, r.self % 1 ? 2 : 0)}</td>
      <td class="num">${fmt(r.delegated, r.delegated % 1 ? 2 : 0)}</td>
      <td class="num">${fmtPct(r.pct, 1)}<span class="pbar${r.pct >= 100 ? ' full' : ''}"><i style="width:${r.pct}%"></i></span></td>
      <td class="num">${fmt(r.daysSinceJoin, 1)}</td>
      <td class="num">${fmt(r.pointsPerDay)}</td>
      <td class="num">${fmt(r.points)}</td>
      <td class="num">${r.pool === 'none' ? '–' : fmtPct(r.poolShare * 100, 3)}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="9" class="muted">No validator in the snapshot matches.</td></tr>';
  $('#tblNote').textContent = `${list.length} of ${rows.length} shown. "Est. share of pool" = estimated points ÷ total estimated points of validators in the same pool (full-seat pool or draw pool). Estimates only.`;
  maybeLookup(q);
}

// ---- live chain reads (browser → Clarke RPC) ----
async function initLive() {
  let viem;
  try { viem = await import('./vendor/viem.min.js'); } // self-hosted esbuild bundle of viem 2.37.2 (see scripts/viem-entry.js)
  catch { viem = await import('https://cdn.jsdelivr.net/npm/viem@2.37.2/+esm'); } // CDN fallback
  const [stakingAbi, walletAbi] = await Promise.all([
    fetch('./abi/staking.json').then((r) => r.json()),
    fetch('./abi/validator-wallet.json').then((r) => r.json()),
  ]);
  const client = viem.createPublicClient({ transport: viem.http(RPC, { batch: true, retryCount: 3, retryDelay: 1500, timeout: 20000 }) });
  live = { viem, client, stakingAbi, walletAbi };
  await refreshLive();
  setInterval(refreshLive, 60000);
}

const rd = (fn, args = [], address = STAKING, abi = live.stakingAbi) => live.client.readContract({ address, abi, functionName: fn, args });

async function refreshLive() {
  try {
    const epoch = await rd('epoch');
    const [ep, minDur, zeroDur, active, joined, block] = await Promise.all([
      rd(epoch % 2n === 0n ? 'epochEven' : 'epochOdd'), rd('epochMinDuration'), rd('epochZeroMinDuration'),
      rd('selectableValidatorsCount'), rd('validatorsJoinedCount'), live.client.getBlockNumber(),
    ]);
    const start = Number(ep[0]);
    const dur = Number(epoch === 0n ? zeroDur : minDur);
    nextEpochAt = start + dur;
    renderEpoch({ current: Number(epoch), start, minDurationS: dur, finalized: data?.epoch.finalized ?? '–', activeValidators: Number(active) }, { number: Number(block) });
    const diff = data ? Number(joined) - data.totals.validators : 0;
    setStatus(`Live · block ${fmt(Number(block))} · ${fmt(Number(joined))} joined${diff > 0 ? ` (+${diff} since snapshot)` : ''}`, true);
  } catch (e) {
    console.warn('live read failed', e);
    if (data) setStatus(`Snapshot · live RPC read failed (${e.shortMessage || e.message || 'error'}), retrying in 60 s`, false);
  }
}

let lastLookup = '';
async function maybeLookup(q) {
  const box = $('#lookup');
  const isAddr = /^0x[0-9a-f]{40}$/.test(q);
  if (!isAddr) { box.classList.add('hidden'); lastLookup = ''; return; }
  if (q === lastLookup) return;
  lastLookup = q;
  box.classList.remove('hidden');
  if (!live) {
    if (liveError) { box.innerHTML = `Live reader unavailable (${esc(liveError)}). Snapshot data for this address is shown in the table.`; return; }
    box.innerHTML = 'Live reader loading…'; setTimeout(() => { if (lastLookup === q) { lastLookup = ''; maybeLookup(q); } }, 1500); return;
  }
  box.innerHTML = `Reading <code>${q}</code> live from Clarke…`;
  try {
    const addr = live.viem.getAddress(q);
    const isVal = await rd('isValidator', [addr]);
    if (!isVal) { box.innerHTML = `<code>${short(q)}</code> is not a validator wallet on Clarke (checked live via <code>isValidator()</code>). Search for the validator wallet address, not the owner or operator key.`; return; }
    const [view, idt, minStake] = await Promise.all([
      rd('validatorView', [addr]), rd('getIdentity', [], addr, live.walletAbi).catch(() => null), rd('validatorMinStake'),
    ]);
    const g = (x) => Number(live.viem.formatEther(x));
    const line = g(minStake);
    const self = E.selfStake({ vStake: g(view.vStake), vDeposit: g(view.vDeposit), vWithdrawal: g(view.vWithdrawal) });
    const snap = rows.find((r) => r.address === q);
    const points = snap ? E.estPoints(snap.selfDeposits, self, Date.now() / 1000) : null;
    const theDayHint = E.pointsPerDay(self);
    box.innerHTML = `<b>${esc(idt?.moniker || '(no moniker)')}</b> <span class="muted">${short(q)} · live read</span><br>
      Self-stake <b>${fmt(self, 2)} GEN</b> · delegated ${fmt(g(view.dStake), 2)} GEN · ${fmtPct(E.pctToLine(self, line), 2)} of the ${fmt(line)} line
      · gap <b>${fmt(E.gapToLine(self, line), 2)} GEN</b> · ${self >= line ? `<span class="tag seat">full-seat pool · ${E.fullSeats(self, line)} seat(s)</span>` : self > 0 ? '<span class="tag draw">draw pool</span>' : '<span class="tag">no stake</span>'}<br>
      <span class="muted">Estimates:</span> ${fmt(theDayHint)} pts/day at current self-stake${points != null ? ` · ≈ ${fmt(points)} pts to date` : ''}${snap ? ` · ≈ ${fmtPct(snap.poolShare * 100, 3)} of ${snap.pool} pool (snapshot)` : ' · not in snapshot yet (joined after it)'}${snap ? ` · ${fmt(snap.daysSinceJoin, 1)} / 30 days since join (uptime proxy)` : ''}`;
  } catch (e) {
    box.innerHTML = `Live read failed (${esc(e.shortMessage || e.message)}). The RPC may be rate-limiting; try again in a minute.`;
  }
}

// ---- wire up ----
$('#stakingLink').href = `${EXPLORER}/address/${STAKING}`; $('#stakingLink').textContent = short(STAKING);
$('#consensusLink').href = `${EXPLORER}/address/${CONSENSUS_MAIN}`; $('#consensusLink').textContent = short(CONSENSUS_MAIN);
$('#q').addEventListener('input', renderTable);
$('#pool').addEventListener('change', renderTable);
document.querySelectorAll('th[data-k]').forEach((th) => th.addEventListener('click', () => {
  const k = th.dataset.k; if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = k === 'moniker' || k === 'rank' ? 1 : -1; }
  renderTable();
}));
if (HIGHLIGHT) $('#q').value = '';
setInterval(tick, 1000);

loadSnapshot().then(tick).catch((e) => setStatus(`Snapshot failed: ${e.message}`, false));
initLive().catch((e) => { liveError = e.message || String(e); console.warn('live reader unavailable', e); });
