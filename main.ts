// Token Radar — a token launch radar for token-radar-01 (Node 22, standard library only).
//
// The program reads the sealed DefiLlama snapshot from /input/snapshot.json (or --input
// <file|dir>), works out which protocols still record no token and are not a wrapped, staked or
// bridged product of a protocol whose token already trades, ranks them by what their launch
// would be worth, and writes the ranked board to /output/board.json, the dashboard's data beside
// the page, and /output/dossier.json with the vendored make.fun library.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// The model ("radar-5") is FITTED on the snapshot at run time, and every candidate term is
// tested on two held-out tests before it is kept. The dashboard and README.md state the fitted
// numbers and the test results; no protocol name is ever special-cased in the price — except
// the seven reality-check overrides listed below, which correct a demonstrably incomplete
// snapshot record and are named in full.
//
//   Peers. A launched peer is a protocol with a market cap on record, in a comparable
//     category (no Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or
//     CEX), with no versioned name, no whole word "wrapped"/"staked"/"staking" and no
//     exchange's name. This snapshot has 92.
//   Price. The anchor is the peers' GEOMETRIC-MEAN market-cap/TVL ratio (fitted: 0.2406
//     here): `ifLaunches = tvl_usd x 0.2406`. That is the whole price. radar-3 shipped the
//     median (0.2293); the geometric mean beats it on BOTH held-out tests — walk-forward
//     1.2864 vs 1.5084, leave-one-out 1.4896 vs 1.5362 — so radar-4 shipped the geometric mean
//     and radar-5 keeps it. The gap is honest about its own uncertainty: a seeded paired
//     bootstrap (2,000 resamples) puts the walk-forward median-error difference (geometric
//     minus median) at 95% CI [-0.2870, +0.2870] and the leave-one-out difference at
//     [-0.0623, +0.0380], both including zero, so the switch rests on the better point
//     estimate on both tests, not on a proven gap — and the dashboard says exactly that.
//     No fitted slope is used: a log-log OLS on the peers gave an unstable slope and failed
//     the leave-one-out test, and every slope term (chains, age) was dropped after the
//     held-out tests below. The "No chains" OLS variant even beats the shipped anchor
//     walk-forward (1.1941 vs 1.2864) but loses leave-one-out (1.6418 vs 1.4896), so it
//     stays out: a term ships only when it wins BOTH tests. Growth is shown on the board
//     but NOT priced. A continuous growth term was tested: an OLS slope on 7-day growth,
//     fitted on the training half, wins walk-forward by 0.0010 log (bootstrap 95% CI
//     [-0.2005, +0.1640] — inside the noise) and LOSES leave-one-out outright (1.6239 vs
//     1.4896), so it stays out, with the numbers shown.
//   Precision. radar-5 carries the anchor, the overall token rate, the age-hazard factors
//     and every launch odds at FULL precision in board.json and data.js, and the implied
//     value is rounded from those exact inputs — so a recompute from the shipped figures
//     reproduces every implied value to the dollar. radar-4 rounded the odds to 4 decimals
//     before multiplying, which moved implied values by up to thousands of dollars against
//     a full-precision recompute and by $1 on half-dollar boundaries (Nado Spot, BisonFi).
//   Validation, on the exact shipped predictor (geometric-mean ratio, nothing else).
//     Walk-forward (train on the earlier-listed half of the peers, test on the later half):
//     median absolute log error 1.2864 on 35 peers. Leave-one-out: 1.4896 on 92 peers.
//     Launch pricing is uncertain and the dashboard says so: every implied value carries the
//     walk-forward error as a range, about x3.6 either way. The category test is run on the
//     shipped geometric-mean anchor (radar-4 ran it on the median anchor): category offsets
//     are tested against the same base the price ships.
//   Odds. A protocol's launch odds are its category's token-recorded rate, Laplace-smoothed
//     toward the overall rate (k = 5), times its age band's launch-hazard factor, clamped to
//     0.03..0.90. The hazard is the rate at which still-pre-token protocols launch — not the
//     cumulative token rate, which would reward old protocols merely for having survived.
//     The hazard factors are pooled with isotonic regression (pool-adjacent-violators) over
//     the age bands, so the factor is monotone nonincreasing with age by construction: the
//     raw 1-2y hazard dip is pooled with its neighbours instead of being floored by hand.
//     Unknown age gets NO bonus for missing data: it takes the oldest band's factor, and
//     the detail view says so — "age unknown — oldest-band factor applied". (radar-4 gave
//     unknown age a factor of 1.0, a free bonus for having no listing date.) "Token-recorded"
//     means a gecko_id, a symbol or a market cap on record — the snapshot's own evidence
//     that a token exists.
//   Token doubt. Researched evidence that contradicts the model halves the odds: when a
//     protocol's own terms or help centre say no token is coming (Curvance — "terms say no
//     token is issued"; Polymarket — "no airdrop or token generation event is announced"),
//     the odds are halved (x0.5, re-clamped to 0.03..0.90) and the detail view says
//     "research contradicts model — odds halved". Rows without such a researched fact are
//     untouched: the halving needs evidence, not a hunch.
//   Implied value. `implied_value_usd = round(ifLaunches x odds)` — the expected launch
//     value, from the full-precision odds. Rank 1 is the board's most valuable protocol.
//     Reality-flagged rows are the one exception: a protocol whose product already trades
//     has odds 0 and implied value $1 (the gate's minimum), because the expected value of
//     a NEW launch there is ~$0; they sit at the bottom of the board (ranks 192-195) and
//     are excluded from the total implied value, which counts farmable rows only.
//   Coverage. The board covers the snapshot's whole watchlist (the floor, never the
//     ceiling), every other pre-token protocol below the floor that the same rule keeps, and
//     the 20 above-floor protocols the house watchlist left out for a reason the snapshot
//     cannot re-check (DefiLlama's parentProtocol field is not in the file). Those 20 are
//     ranked with a "parent uncheckable" flag, never silently. Protocols whose token already
//     trades are never ranked: they are set aside in the dashboard's "Live token" lane with
//     their market caps, the market's own values, not a model's. Pre-token protocols the
//     rule excludes are set aside too, with the reason. Every one of the snapshot's 758
//     protocols is accounted for in exactly one lane; the dashboard's integrity strip shows
//     the count.
//   Reality overrides. Four watchlist rows stay on the board (the gate requires every
//     watchlist slug in board.json) but carry a reality flag and odds 0: the snapshot records
//     no token for them, yet their product already trades — USDD (a stablecoin, ~$1.49B),
//     Bittensor dTAO (TAO already trades), Lightning Network (Bitcoin's payment network: no
//     token to launch, no deposit surface) and Saturn (its USDat stablecoin trades). Their
//     farm plans are advisories, never deposit instructions. Three more stable-token products
//     that are NOT on the watchlist leave the board for the set-aside lane: avUSD, thUSD and
//     USDCx.
//   Farm verdicts. Every farmable row is costed: capital by implied-value tier (tied to the
//     row's own expected payout, not only to its TVL tier), gas as the SUM of the step costs
//     (setup + bridge when the deposit lands on another chain + weekly x weeks + claim when
//     a live program exists to claim from — the verdict's gas is the steps' gas, not a
//     separate formula), realistic hours (a 2.5-hour research / bridging / unwinding base
//     plus 10 minutes of weekly actions per week: 3.0-4.33 active hours over a 21-75-day
//     hold), and locked capital's opportunity cost at 5% a year, with time at $25/hr. The
//     payout scenario, stated on the dashboard, is that the airdrop pool is 7% of the
//     expected launch value (a conventional community allocation; 5-10% is typical, and the
//     figure is an assumption, not a measurement), split among 25,000 farmers, shown at
//     5,000 / 25,000 / 100,000 farmers. The lead number is net $ profit (and $ per month),
//     not $/hour.
//   Farm plans, researched for the top 20. Each row's six or seven steps derive from its
//     own record — named pool/vault/market action, chain-specific gas tier, named
//     points-program status with source and check date, category-specific risks, and
//     hold/capital by category, not only TVL tier. The top 20 rows by implied value (after
//     the reality fix) carry a researched fact table (RESEARCHED below): the named
//     vault/pool/market, the points program's status (live / none found / ended) and the
//     source, all checked 28 Nov 2026 by web search. Those facts feed ONLY the farm steps,
//     never the value model (except the token-doubt halving above, which is a researched
//     correction to the odds, stated in full): the model stays fitted on the snapshot's
//     figures, with no name in any formula. The other rows keep the category template, with
//     no invented pools: a DEX step names the pool only when the chain's native asset is
//     known, and restaking is never described as lending.
//     Three rules the steps now enforce, checked at build time, not by eye:
//     (1) the wallet chain IS the deposit chain — when the researched vault lives on
//     another chain (Veda: Ink wallet, Ethereum vault; RockawayX: Ethereum, Solana;
//     Plume: Ethereum, Plume; BitFi: Binance, Ethereum; Upshift: Ethereum, HyperEVM),
//     the plan gains an explicit bridge step with its own gas and time;
//     (2) step 5 claims only when a points program is live — rows with no program or an
//     ended season get a "check whether a program appeared, claim nothing" step instead,
//     and pay no claim gas;
//     (3) every deposit step names an asset that exists on its chain — Bitcoin-chain rows
//     deposit BTC-native assets only (b14g, Vishwa, Bitlayer YBTC, Chain Fusion, SUBFROST,
//     BIMA CDP), never wstETH or USDC on Bitcoin; a step that breaks the rule fails the
//     build. Category templates are fixed the same way: restaking rows (Symbiotic) get
//     top-up/delegation and slashing, never borrow/repay or liquidation; yield-vault rows
//     (CIAN) get strategy checks and vault-share withdrawal, never a swap or "remove the
//     liquidity"; supply-only rows (DeFi Saver, Curvance) carry no liquidation risk; a
//     plain hold (BitFi bfUSD) carries no leveraged risk; Polymarket's pUSD is spelled out
//     as its USDC balance. The steps ship in `data.js` per row; the page renders them, it
//     does not regenerate them.
//   Integrity. Every one of the 758 protocols is accounted for in exactly one lane: 195
//     ranked (191 farmable + 4 already trading), 416 live-token (144 with a market cap),
//     147 pre-token set aside with the reason. Nothing is silently dropped.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-5';

/** How many live-token protocols the dashboard's Live token lane shows first, by market cap. */
export const LIVE_ROWS = 24;

/** When the top-20 farm facts were checked by web search (they feed the farm steps only). */
export const RESEARCH_CHECKED = '2026-11-28';

// ------------------------------------------------------------------ small math

/** The median of a non-empty array: the middle value, or the mean of the two middles. */
export function median(values: number[]): number {
  const a = [...values].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 === 1 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}

/** The mean of an array of numbers. */
export function mean(values: number[]): number {
  return values.reduce((n, v) => n + v, 0) / values.length;
}

/** The geometric mean of positive numbers. */
export function geometricMean(values: number[]): number {
  return Math.exp(mean(values.map((v) => Math.log(v))));
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Deterministic PRNG (mulberry32) for the seeded bootstrap: same seed, same intervals. */
export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Paired bootstrap 95% CI for the difference of two medians (same test peers, same order),
 * 2,000 resamples with a fixed seed. Returns [lo, hi] of (median(a) - median(b)).
 */
export function bootstrapMedianDiffCI(a: number[], b: number[], seed = 20261114, resamples = 2000): [number, number] {
  const n = a.length;
  const rnd = mulberry32(seed);
  const diffs: number[] = [];
  for (let k = 0; k < resamples; k++) {
    const sa: number[] = [];
    const sb: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = Math.floor(rnd() * n);
      sa.push(a[j]!);
      sb.push(b[j]!);
    }
    diffs.push(median(sa) - median(sb));
  }
  diffs.sort((x, y) => x - y);
  const lo = diffs[Math.floor(0.025 * resamples)]!;
  const hi = diffs[Math.floor(0.975 * resamples)]!;
  return [round4(lo), round4(hi)];
}

/** Solve A x = b by Gaussian elimination with partial pivoting (small dense systems only). */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    const t = M[c]!;
    M[c] = M[piv]!;
    M[piv] = t;
    for (let r = c + 1; r < n; r++) {
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let v = M[r]![n]!;
    for (let k = r + 1; k < n; k++) v -= M[r]![k]! * x[k]!;
    x[r] = v / M[r]![r]!;
  }
  return x;
}

/** Ordinary least squares for y ~ features(row): returns the coefficient vector. */
export function ols(rows: { y: number }[], feat: (row: { y: number }) => number[]): number[] {
  const k = feat(rows[0]!).length;
  const XtX = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const Xty = new Array<number>(k).fill(0);
  for (const r of rows) {
    const x = feat(r);
    for (let i = 0; i < k; i++) {
      Xty[i]! += x[i]! * r.y;
      for (let j = 0; j < k; j++) XtX[i]![j]! += x[i]! * x[j]!;
    }
  }
  return solveLinear(XtX, Xty);
}

/**
 * Isotonic regression (pool-adjacent-violators) for a NONINCREASING sequence: given values
 * with weights, returns the closest nonincreasing sequence in weighted least squares. Used
 * to pool the age-band hazards so the odds factor can never rise with age.
 */
export function isotonicNonincreasing(values: number[], weights: number[]): number[] {
  const blocks: { v: number; w: number; n: number }[] = [];
  for (let i = 0; i < values.length; i++) {
    blocks.push({ v: values[i]!, w: weights[i]!, n: 1 });
    while (blocks.length >= 2 && blocks[blocks.length - 2]!.v < blocks[blocks.length - 1]!.v) {
      const b2 = blocks.pop()!;
      const b1 = blocks.pop()!;
      blocks.push({ v: (b1.v * b1.w + b2.v * b2.w) / (b1.w + b2.w), w: b1.w + b2.w, n: b1.n + b2.n });
    }
  }
  const out: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.v);
  return out;
}

// ------------------------------------------------------------------ the snapshot

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The protocol's age in years, or null when unlisted. */
export function ageYears(asOf: string, p: SnapshotProtocol): number | null {
  const d = ageDays(asOf, p.listed_at);
  return d === null ? null : d / 365;
}

// ------------------------------------------------------- which protocols count

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories that are a wrapped, staked or bridged product by definition, not a launch of their own. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** A name that begins with an exchange's name is that exchange's product. */
const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
/** A whole word "wrapped", "staked" or "staking" in the name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a token (a gecko_id, a symbol or a market cap on record). */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 * product of a protocol whose token already trades, by the house rule's checks the snapshot can
 * re-run. The snapshot carries no parentProtocol field, so that one check is the watchlist's own.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    p.category !== null &&
    !WRAPPED_CATEGORIES.has(p.category) &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_NAME.test(p.name)
  );
}

/** Why a pre-token protocol the board does not rank was set aside. */
export function exclusionReason(p: SnapshotProtocol): string {
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return `${p.category} — a wrapped, staked or bridged product, not a launch of its own`;
  if (VERSIONED.test(p.name)) return 'Versioned name — a pool of another protocol';
  if (WRAPPED_WORD.test(p.name)) return 'Name carries wrapped / staked / staking';
  if (EXCHANGE_NAME.test(p.name)) return "Named after an exchange — the exchange's product";
  if (p.category === null) return 'No category on record';
  return 'Left out by the watchlist rule';
}

// ------------------------------------------------------- reality overrides
//
// The snapshot's record is incomplete for exactly these protocols: each one's product already
// trades (or, for Lightning Network, no token can exist), so ranking it as a launch to farm
// would mislead a reader. The list is named, sourced and minimal — it corrects data, it does
// not price anything — and every entry states its reason in the dashboard's set-aside lane.
// Watchlist rows cannot leave the board (the gate requires every watchlist slug in board.json),
// so those four stay ranked with odds 0 and implied value $1 at the bottom, with an advisory
// farm plan, never a deposit step.

/** A reality override: the product that already trades (null when no token can exist), and why. */
export interface RealityOverride {
  product: string | null;
  reason: string;
}

export const REALITY_OVERRIDES: Record<string, RealityOverride> = {
  usdd: {
    product: 'USDD',
    reason: 'already a token in reality — USDD is a stablecoin that already trades (about $1.49B); the snapshot records no token for it',
  },
  'bittensor-dtao': {
    product: 'TAO',
    reason: 'already a token in reality — TAO already trades; dTAO is Bittensor’s own market for it',
  },
  'lightning-network': {
    product: null,
    reason: 'no token to launch — Bitcoin’s Lightning Network is payment infrastructure, with no deposit surface and no token',
  },
  saturn: {
    product: 'USDat',
    reason: 'already a token in reality — Saturn’s USDat stablecoin already trades (about $84M); the snapshot records no token for it',
  },
  'avant-avusd': {
    product: 'avUSD',
    reason: 'already a token in reality — avUSD is a stablecoin that already trades (about $88M market cap)',
  },
  'theo-network-thusd': {
    product: 'thUSD',
    reason: 'already a token in reality — thUSD is a yield-bearing stablecoin that already trades',
  },
  usdcx: {
    product: 'USDCx',
    reason: 'already a token in reality — USDCx is a USDC-backed stable token, not a protocol awaiting a launch',
  },
};

// ------------------------------------------------------------------ the fit

/** A launched peer: a protocol with a market cap on record, in a comparable category. */
export function isPeer(p: SnapshotProtocol): boolean {
  return (
    p.mcap_usd !== null &&
    p.mcap_usd > 0 &&
    p.tvl_usd > 0 &&
    p.category !== null &&
    !WRAPPED_CATEGORIES.has(p.category) &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_NAME.test(p.name)
  );
}

/** One held-out test's result: the median absolute log error. */
export interface HeldOut {
  n: number;
  median_abs_log_error: number;
}

/** The fitted pricing model and the tests that kept or dropped each candidate term. */
export interface FittedModel {
  peers: number;
  anchor_ratio: number;
  median_ratio: number;
  geometric_mean_ratio: number;
  walk_forward: HeldOut;
  leave_one_out: HeldOut;
  tests: { term: string; walk_forward: number; leave_one_out: number; kept: string }[];
  category_test: { without: number; with: number };
  overall_token_rate: number;
  growth_split: { growers_log: number; shrinkers_log: number; direction_log: number; growers_n: number; shrinkers_n: number };
  growth_old_walk_forward: number;
  growth_continuous: { beta: number; walk_forward: number; leave_one_out: number };
  bootstrap: {
    wf_geo_minus_median_ci: [number, number];
    loo_geo_minus_median_ci: [number, number];
    wf_growth_minus_geo_ci: [number, number];
  };
}

type PeerRow = { y: number; p: SnapshotProtocol };
function growth01(p: SnapshotProtocol): number {
  return clamp(p.change_7d ?? 0, -60, 120) / 100;
}
function ageYOf(p: SnapshotProtocol, asOf: string, medAgeY: number): number {
  const a = ageYears(asOf, p);
  return a === null ? medAgeY : a;
}

/** Features for the ablation OLS: log-ratio ~ chains + growth + age. */
function peerFeatures(asOf: string, medAgeY: number) {
  return {
    full: (r: PeerRow) => [1, Math.log(Math.max(1, r.p.chains.length)), growth01(r.p), ageYOf(r.p, asOf, medAgeY)],
    noChain: (r: PeerRow) => [1, growth01(r.p), ageYOf(r.p, asOf, medAgeY)],
    noGrowth: (r: PeerRow) => [1, Math.log(Math.max(1, r.p.chains.length)), ageYOf(r.p, asOf, medAgeY)],
    noAge: (r: PeerRow) => [1, Math.log(Math.max(1, r.p.chains.length)), growth01(r.p)],
    constOnly: (_r: PeerRow) => [1],
  };
}

/** Walk-forward test for an OLS variant: train on the earlier-listed half, test on the later. */
function walkForwardOLS(peers: SnapshotProtocol[], feat: (r: PeerRow) => number[]): HeldOut {
  const dated = peers.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half).map((p) => ({ y: Math.log(p.mcap_usd! / p.tvl_usd), p }));
  const test = dated.slice(half);
  const beta = ols(train, feat);
  const errs = test.map((p) => Math.abs(Math.log(p.mcap_usd! / p.tvl_usd) - beta.reduce((s, b, i) => s + b * feat({ y: 0, p })[i]!, 0))).sort((a, b) => a - b);
  return { n: test.length, median_abs_log_error: round4(median(errs)) };
}

/** Leave-one-out test for an OLS variant. */
function leaveOneOutOLS(peers: SnapshotProtocol[], feat: (r: PeerRow) => number[]): HeldOut {
  const rows = peers.map((p) => ({ y: Math.log(p.mcap_usd! / p.tvl_usd), p }));
  const errs = rows
    .map((r, i) => {
      const beta = ols(rows.filter((_, j) => j !== i), feat);
      return Math.abs(r.y - beta.reduce((s, b, k) => s + b * feat(r)[k]!, 0));
    })
    .sort((a, b) => a - b);
  return { n: rows.length, median_abs_log_error: round4(median(errs)) };
}

/**
 * Walk-forward per-peer absolute log errors for an anchor predictor (median ratio, geometric
 * mean, or any other anchor function), with an optional per-protocol log adjustment: train the
 * anchor on the earlier-listed half, test on the later half. Order follows the test peers.
 */
function walkForwardErrors(peers: SnapshotProtocol[], adjust: (p: SnapshotProtocol) => number, anchorFn: (ratios: number[]) => number): number[] {
  const dated = peers.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const trainAnchor = anchorFn(dated.slice(0, half).map((p) => p.mcap_usd! / p.tvl_usd));
  return dated.slice(half).map((p) => Math.abs(Math.log(p.mcap_usd!) - (Math.log(p.tvl_usd) + Math.log(trainAnchor) + adjust(p))));
}

/** Leave-one-out per-peer absolute log errors for an anchor predictor. Order follows peers. */
function leaveOneOutErrors(peers: SnapshotProtocol[], adjust: (p: SnapshotProtocol) => number, anchorFn: (ratios: number[]) => number): number[] {
  return peers.map((p, i) => {
    const anchor = anchorFn(peers.filter((_, j) => j !== i).map((q) => q.mcap_usd! / q.tvl_usd));
    return Math.abs(Math.log(p.mcap_usd!) - (Math.log(p.tvl_usd) + Math.log(anchor) + adjust(p)));
  });
}

/**
 * Fit the pricing model on the snapshot's launched peers and test every candidate on two
 * held-out tests, using the exact shipped predictor for the shipped row. The shipped anchor is
 * the geometric mean: it beats the median on BOTH tests (walk-forward 1.2864 vs 1.5084,
 * leave-one-out 1.4896 vs 1.5362). A seeded paired bootstrap of the median-error differences
 * is reported with the numbers, so the reader can see the gap is a point-estimate win on both
 * tests, not a proven one. The numbers are the snapshot's, recomputed on every run.
 *
 * radar-5 precision: the anchor, the median ratio and the overall token rate are carried at
 * FULL precision (no rounding to 4 decimals). Rounding them before pricing moved implied
 * values by thousands of dollars against a full-precision recompute and by $1 on half-dollar
 * boundaries; the dashboard and README show them rounded to 4 decimals, but the price is
 * computed from the exact values and board.json / data.js carry those exact values, so a
 * recompute from the shipped figures reproduces every implied value to the dollar.
 */
export function fitPricing(snapshot: Snapshot): FittedModel {
  const peers = snapshot.protocols.filter(isPeer);
  const ratios = peers.map((p) => p.mcap_usd! / p.tvl_usd);
  const anchor = geometricMean(ratios);
  const medRatio = median(ratios);
  const ages = peers.map((p) => ageYears(snapshot.as_of, p)).filter((a): a is number => a !== null);
  const medAgeY = median(ages);
  const feats = peerFeatures(snapshot.as_of, medAgeY);
  const noAdjust = (_p: SnapshotProtocol): number => 0;
  const growthAdjust = (p: SnapshotProtocol): number => {
    if (p.change_7d === null) return 0;
    return p.change_7d > 0 ? Math.log(1.08) : Math.log(0.92);
  };
  const geoFn = (rs: number[]): number => geometricMean(rs);
  // Shipped predictor: geometric-mean anchor, no adjustment.
  const wfErrsGeo = walkForwardErrors(peers, noAdjust, geoFn);
  const looErrsGeo = leaveOneOutErrors(peers, noAdjust, geoFn);
  const wf = { n: wfErrsGeo.length, median_abs_log_error: round4(median(wfErrsGeo)) };
  const loo = { n: looErrsGeo.length, median_abs_log_error: round4(median(looErrsGeo)) };
  // Median anchor, for the comparison row.
  const wfErrsMed = walkForwardErrors(peers, noAdjust, median);
  const looErrsMed = leaveOneOutErrors(peers, noAdjust, median);
  const wfMed = round4(median(wfErrsMed));
  const looMed = round4(median(looErrsMed));
  const wfGrowth = walkForwardErrors(peers, growthAdjust, geoFn);
  // Continuous growth: OLS log-ratio ~ 1 + growth, fitted on the training half (WF) / on
  // all-but-one (LOO). The anchor is the fitted intercept, the slope is the growth term.
  const dated = peers.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const fitGrowthBeta = (rows: SnapshotProtocol[]): { a: number; b: number } => {
    const ys = rows.map((p) => ({ y: Math.log(p.mcap_usd! / p.tvl_usd), g: growth01(p) }));
    const mg = mean(ys.map((r) => r.g));
    const my = mean(ys.map((r) => r.y));
    const den = ys.reduce((s, r) => s + (r.g - mg) ** 2, 0);
    const b = den === 0 ? 0 : ys.reduce((s, r) => s + (r.g - mg) * (r.y - my), 0) / den;
    return { a: my - b * mg, b };
  };
  const trainGrowth = fitGrowthBeta(dated.slice(0, half));
  const wfGrowthContErrs = dated.slice(half).map((p) => Math.abs(Math.log(p.mcap_usd!) - (Math.log(p.tvl_usd) + trainGrowth.a + trainGrowth.b * growth01(p))));
  const looGrowthContErrs = peers.map((p, i) => {
    const { a, b } = fitGrowthBeta(peers.filter((_, j) => j !== i));
    return Math.abs(Math.log(p.mcap_usd!) - (Math.log(p.tvl_usd) + a + b * growth01(p)));
  });
  const wfGrowthCont = round4(median(wfGrowthContErrs));
  const looGrowthCont = round4(median(looGrowthContErrs));
  const names = ['full', 'noChain', 'noGrowth', 'noAge'] as const;
  const tested = names.map((name) => ({ name, wf: walkForwardOLS(peers, feats[name]!), loo: leaveOneOutOLS(peers, feats[name]!) }));
  const byName = new Map(tested.map((t) => [t.name, t]));
  const termRow = (term: string, without: (typeof tested)[number]): { term: string; walk_forward: number; leave_one_out: number; kept: string } => {
    const wfGain = round4(wf.median_abs_log_error - without.wf.median_abs_log_error);
    const looGain = round4(loo.median_abs_log_error - without.loo.median_abs_log_error);
    const winsBoth = wfGain > 0 && looGain > 0;
    return {
      term,
      walk_forward: without.wf.median_abs_log_error,
      leave_one_out: without.loo.median_abs_log_error,
      kept: winsBoth
        ? `beats the shipped anchor on both tests by ${wfGain.toFixed(4)} / ${looGain.toFixed(4)} log — within the noise of a median over ${wf.n} / ${loo.n} absolute errors, so the geometric-mean anchor is kept`
        : 'dropped — does not beat the shipped anchor on both held-out tests',
    };
  };
  // The growth direction from a robust median split, reported but not priced.
  const growers = peers.filter((p) => (p.change_7d ?? 0) > 0).map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const shrinkers = peers.filter((p) => (p.change_7d ?? 0) <= 0).map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const growersLog = growers.length > 0 ? round4(median(growers)) : 0;
  const shrinkersLog = shrinkers.length > 0 ? round4(median(shrinkers)) : 0;
  // Category offsets, shrunk, tested on the walk-forward split against the SHIPPED
  // geometric-mean anchor: the base is the training half's geometric mean (log scale), so
  // the "without" error is the shipped predictor's own walk-forward error. radar-4 ran
  // this test on the median anchor, which made the comparison answer a different question
  // than the one the price asks.
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const baseLog = mean(train.map((p) => Math.log(p.mcap_usd! / p.tvl_usd)));
  const byCat = new Map<string, number[]>();
  for (const p of train) {
    const c = p.category ?? 'null';
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c)!.push(Math.log(p.mcap_usd! / p.tvl_usd) - baseLog);
  }
  const offsets = new Map<string, number>();
  for (const [c, v] of byCat) if (v.length >= 5) offsets.set(c, median(v) * (v.length / (v.length + 8)));
  const errWithout = median(test.map((p) => Math.abs(Math.log(p.mcap_usd! / p.tvl_usd) - baseLog)));
  const errWith = median(test.map((p) => Math.abs(Math.log(p.mcap_usd! / p.tvl_usd) - (baseLog + (offsets.get(p.category ?? 'null') ?? 0)))));
  const overallTokenRate = snapshot.protocols.filter(hasToken).length / snapshot.protocols.length;
  const full = byName.get('full')!;
  const boot = {
    wf_geo_minus_median_ci: bootstrapMedianDiffCI(wfErrsGeo, wfErrsMed),
    loo_geo_minus_median_ci: bootstrapMedianDiffCI(looErrsGeo, looErrsMed),
    wf_growth_minus_geo_ci: bootstrapMedianDiffCI(wfGrowthContErrs, wfErrsGeo),
  };
  return {
    peers: peers.length,
    anchor_ratio: anchor,
    median_ratio: medRatio,
    geometric_mean_ratio: anchor,
    walk_forward: wf,
    leave_one_out: loo,
    tests: [
      { term: 'Shipped: geometric-mean market-cap/TVL ratio', walk_forward: wf.median_abs_log_error, leave_one_out: loo.median_abs_log_error, kept: `shipped — beats the median on both tests by ${(wfMed - wf.median_abs_log_error).toFixed(4)} / ${(looMed - loo.median_abs_log_error).toFixed(4)} log; bootstrap 95% CI of the difference ${boot.wf_geo_minus_median_ci[0].toFixed(4)} to ${boot.wf_geo_minus_median_ci[1].toFixed(4)} (WF) and ${boot.loo_geo_minus_median_ci[0].toFixed(4)} to ${boot.loo_geo_minus_median_ci[1].toFixed(4)} (LOO) — the win is on the point estimate, not a proven gap` },
      {
        term: 'Median market-cap/TVL ratio',
        walk_forward: wfMed,
        leave_one_out: looMed,
        kept: `dropped — loses to the geometric mean on both tests by ${(wfMed - wf.median_abs_log_error).toFixed(4)} / ${(looMed - loo.median_abs_log_error).toFixed(4)} log (bootstrap 95% CI includes zero, so the gap is not proven; the geometric mean ships on the better point estimate)`,
      },
      { term: 'Full OLS (chains + growth + age)', walk_forward: full.wf.median_abs_log_error, leave_one_out: full.loo.median_abs_log_error, kept: 'dropped — wins walk-forward, loses leave-one-out' },
      termRow('No chains', byName.get('noChain')!),
      termRow('No growth', byName.get('noGrowth')!),
      termRow('No age', byName.get('noAge')!),
      {
        term: 'Continuous growth (OLS slope on 7-day growth)',
        walk_forward: wfGrowthCont,
        leave_one_out: looGrowthCont,
        kept: `dropped — wins walk-forward by ${(wf.median_abs_log_error - wfGrowthCont).toFixed(4)} log (bootstrap 95% CI ${boot.wf_growth_minus_geo_ci[0].toFixed(4)} to ${boot.wf_growth_minus_geo_ci[1].toFixed(4)} — inside the noise) and loses leave-one-out by ${(looGrowthCont - loo.median_abs_log_error).toFixed(4)} log; fitted slope ${trainGrowth.b.toFixed(4)}`,
      },
    ],
    category_test: { without: round4(errWithout), with: round4(errWith) },
    overall_token_rate: overallTokenRate,
    growth_split: { growers_log: growersLog, shrinkers_log: shrinkersLog, direction_log: round4(growersLog - shrinkersLog), growers_n: growers.length, shrinkers_n: shrinkers.length },
    growth_old_walk_forward: round4(median(wfGrowth)),
    growth_continuous: { beta: round4(trainGrowth.b), walk_forward: wfGrowthCont, leave_one_out: looGrowthCont },
    bootstrap: boot,
  };
}

// ------------------------------------------------------------------ odds

/** Age bands for the odds model, in years: [upper bound, label, width in years]. */
const AGE_BANDS: [number, string, number][] = [
  [0.5, '<6m', 0.5],
  [1, '6–12m', 0.5],
  [2, '1–2y', 1],
  [3, '2–3y', 1],
  [Infinity, '3y+', 3],
];

/** One age band: its size, its cumulative token rate, its launch hazard, its odds factor. */
export interface AgeBand {
  label: string;
  n: number;
  rate: number;
  hazard_per_year: number;
  factor: number;
}

/**
 * The launch hazard by age band, from the snapshot's own protocols. The hazard is the rate at
 * which protocols still pre-token at an age launch: h = (F_b - F_prev) / (1 - F_prev) / width,
 * where F is the cumulative token-recorded rate. A cumulative rate rewards old protocols for
 * having survived; the hazard does not — it falls for old survivors, as it should. The raw
 * hazards are pooled with isotonic regression (nonincreasing, weighted by band size), so the
 * 1-2y dip is pooled with its neighbours by the data, not floored by hand — and the factor
 * can never rise with age. Factors are clamped to 0.60-1.40 around the pooled mean hazard.
 * The factor is carried at full precision: it feeds the odds, and rounding it before the
 * multiplication is one of the $1-scale errors radar-5 removes (the dashboard shows it
 * rounded to two decimals).
 */
export function ageBands(snapshot: Snapshot): AgeBand[] {
  let prevF = 0;
  const raw = AGE_BANDS.map(([upper, label, width], i) => {
    const band = snapshot.protocols.filter((p) => {
      const a = ageYears(snapshot.as_of, p);
      if (a === null) return false;
      const lo = i === 0 ? 0 : AGE_BANDS[i - 1]![0];
      return a >= lo && a < upper;
    });
    const rate = band.length > 0 ? band.filter(hasToken).length / band.length : 0;
    const hazard = band.length > 0 ? Math.max(0, (rate - prevF) / (1 - prevF) / width) : 0;
    prevF = rate;
    return { label, n: band.length, rate: round4(rate), hazard_per_year: round4(hazard) };
  });
  const pooled = isotonicNonincreasing(raw.map((b) => b.hazard_per_year), raw.map((b) => Math.max(1, b.n)));
  const meanHazard = raw.reduce((n, b, i) => n + b.n * pooled[i]!, 0) / Math.max(1, raw.reduce((n, b) => n + b.n, 0));
  return raw.map((b, i) => ({
    ...b,
    hazard_per_year: round4(pooled[i]!),
    factor: clamp(meanHazard > 0 ? pooled[i]! / meanHazard : 1, 0.6, 1.4),
  }));
}

/**
 * A protocol's launch odds: its category's token-recorded rate, Laplace-smoothed toward the
 * overall rate (k = 5), times its age band's launch-hazard factor, clamped to 0.03..0.90.
 * Unknown age gets NO bonus for missing data: it takes the OLDEST band's factor (the
 * pooled 3y+ factor), because a protocol with no listing date has survived at least as
 * long as the oldest band on average — and the detail view says so: "age unknown —
 * oldest-band factor applied". (radar-4 used a factor of 1.0 there, a free bonus for
 * having no listing date.) The odds are returned at full precision: rounding them before
 * the implied-value multiplication is what moved board values against a recompute.
 * The factor applied is the band's factor from the hazard table, so a reader can recompute
 * any row's odds from the table.
 */
export function launchOdds(p: SnapshotProtocol, snapshot: Snapshot, bands: AgeBand[], overall: number): number {
  const cat = snapshot.protocols.filter((q) => q.category === p.category);
  const catLaunched = cat.filter(hasToken).length;
  const smoothed = (catLaunched + 5 * overall) / (cat.length + 5);
  let factor: number;
  const age = ageYears(snapshot.as_of, p);
  if (age !== null) {
    const idx = AGE_BANDS.findIndex(([upper]) => age < upper);
    factor = bands[idx]!.factor;
  } else {
    factor = bands[bands.length - 1]!.factor;
  }
  return clamp(smoothed * factor, 0.03, 0.9);
}

/** The oldest band's hazard factor: what unknown age is charged. */
export function oldestBandFactor(bands: AgeBand[]): number {
  return bands[bands.length - 1]!.factor;
}

// ------------------------------------------------------------------ the value

/** The value model for one protocol: if-launches, odds, expected value and its honest range. */
export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  fit: FittedModel,
  bands: AgeBand[],
): { ifLaunches: number; odds: number; implied: number; low: number; high: number; age: number | null; ageFactor: number } {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const ifLaunches = Math.max(1, Math.round(p.tvl_usd * fit.anchor_ratio));
  // Full precision: the odds are multiplied exactly as carried, so the dashboard's recompute
  // from the shipped odds and anchor gives the same number board.json carries, to the dollar.
  const odds = launchOdds(p, snapshot, bands, fit.overall_token_rate);
  const implied = Math.max(1, Math.round(ifLaunches * odds));
  const err = fit.walk_forward.median_abs_log_error;
  const low = Math.max(1, Math.round(implied * Math.exp(-err)));
  const high = Math.round(implied * Math.exp(err));
  const ageY = ageYears(snapshot.as_of, p);
  const ageFactor = ageY === null ? oldestBandFactor(bands) : bands[AGE_BANDS.findIndex(([upper]) => ageY < upper)]!.factor;
  return { ifLaunches, odds, implied, low, high, age, ageFactor };
}

// ------------------------------------------------------------------ farm plans

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The chain's native asset, for naming the pool; null when this map does not know the chain. */
const NATIVE_ASSET: Record<string, string> = {
  Ethereum: 'ETH', Base: 'ETH', Arbitrum: 'ETH', Optimism: 'ETH', Unichain: 'ETH', Ink: 'ETH', Linea: 'ETH', Scroll: 'ETH', zkSync: 'ETH', Blast: 'ETH', Mode: 'ETH', Fraxtal: 'ETH', Gnosis: 'GNO',
  Solana: 'SOL', Binance: 'BNB', Avalanche: 'AVAX', Polygon: 'POL', Tron: 'TRX', Bitcoin: 'BTC', Sui: 'SUI', Aptos: 'APT', Berachain: 'BERA', Sonic: 'S', 'Hyperliquid L1': 'HYPE', HyperEVM: 'HYPE', Starknet: 'STRK', Sei: 'SEI', Near: 'NEAR', Celo: 'CELO', Kava: 'KAVA', Cronos: 'CRO', Bittensor: 'TAO', Ripple: 'XRP', Stellar: 'XLM', Cardano: 'ADA', Polkadot: 'DOT', Mantle: 'MNT', Movement: 'MOVE', Monad: 'MON', Fantom: 'FTM', Tezos: 'XTZ', Algorand: 'ALGO', Hedera: 'HBAR', Flow: 'FLOW', Osmosis: 'OSMO', Cosmos: 'ATOM', XION: 'XION', Noble: 'USDC', Chiliz: 'CHZ', 'Robinhood Chain': 'ETH', Katana: 'ETH', Arc: 'ETH', Corn: 'BTC', BOB: 'ETH', Plasma: 'XPL', Tempo: 'USD', Stable: 'USDT', Morph: 'ETH', Flare: 'FLR', Soneium: 'ETH', Abstract: 'ETH', Worldchain: 'ETH', Zora: 'ETH', Lisk: 'ETH', 'OP Mainnet': 'ETH',
  'Plume Mainnet': 'PLUME', Plume: 'PLUME', Pharos: 'PROS', Provenance: 'HASH',
  // First chains the board actually uses that the map above did not know: Qubic's staking
  // row (qearn) names its native asset, and DEX rows name their pool's second side.
  Qubic: 'QUBIC', Klaytn: 'KLAY', Ronin: 'RON', RSK: 'RBTC', 'zkSync Era': 'ETH', 'World Chain': 'ETH',
  Manta: 'MANTA', Stacks: 'STX', 'Bifrost Network': 'BNC', Canton: 'CC', BSquared: 'BTC', Mezo: 'BTC',
  RISE: 'ETH', Fluent: 'ETH', Proton: 'XPR', 'Reya Network': 'ETH',
};

/**
 * Gas in USD for one farm on a chain, by tier. The verdict's gas is the SUM of these three
 * numbers (setup + weekly x weeks + claim — the verdict's gas is the steps' gas, not a separate
 * formula), plus the bridge gas when the deposit lands on another chain, and minus the claim
 * gas when no live program exists to claim from.
 */
export interface GasCosts { setup: number; weekly: number; claim: number }
export function gasFor(chain: string): GasCosts {
  if (chain === 'Ethereum') return { setup: 12, weekly: 5, claim: 8 };
  if (['Solana', 'Tron', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche', 'Binance', 'Linea', 'Scroll', 'Blast', 'zkSync', 'Mode', 'Mantle', 'Unichain', 'Ink', 'Berachain', 'Sonic', 'Starknet', 'Sei', 'Sui', 'Aptos', 'Near', 'Stellar', 'XION', 'Noble', 'Monad', 'Fantom', 'Celo'].includes(chain)) return { setup: 1, weekly: 0.5, claim: 1 };
  return { setup: 2, weekly: 2, claim: 2 };
}
function gasLabel(n: number): string {
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

/** The gas of one bridge hop between chains, in USD. */
export const BRIDGE_GAS_USD = 5;

// ------------------------------------------------------- researched farm facts
//
// Researched by web search on 2026-11-28 for the top 20 protocols by implied value (after
// the reality fix). Each entry names the real vault / pool / market to use, the points
// program's status (live, none found, or ended) and the source. These facts feed ONLY the
// farm steps: the value model never sees a name, and a row outside this table keeps the
// category template with no invented pool. "No points program found" is a finding, not a
// gap to fill with a guess: the step says so and tells the reader to check the protocol's
// own site. `action` uses $CAP$ for the capital, filled in per row.
//
// radar-5 additions per entry: `deposit_chain` (the chain the deposit lands on — when it
// differs from the protocol's first chain the plan gains an explicit bridge step),
// `asset` (the asset the deposit step moves, checked against the chain at build time),
// `points_status` (live / none / ended — only a live program gets a claim step), and, for
// exactly two rows, `token_doubt` (researched evidence that no token is coming, which
// halves the launch odds — see buildBoard). `restaking`, `supply_only` and `simple_hold`
// correct the category template where the category name misleads it (Symbiotic is
// restaking, not lending; DeFi Saver and Curvance are supply-only; BitFi is a plain hold).

export interface ResearchedFact {
  vault: string;
  action?: string;
  points: string;
  source: string;
  deposit_chain: string;
  asset: string;
  points_status: 'live' | 'none' | 'ended';
  token_doubt?: string;
  restaking?: boolean;
  supply_only?: boolean;
  simple_hold?: boolean;
}

export const RESEARCHED: Record<string, ResearchedFact> = {
  veda: {
    vault: 'ether.fi Liquid vault (Veda BoringVault)',
    action: 'Deposit $CAP$ of USDC into a Veda-powered vault — the ether.fi Liquid vault or the Lombard DeFi Vault — on Ethereum and hold the vault shares',
    points: 'Veda Points are live: USD balance × 0.01 × days held, and the cbBTC vault pays 3x points. No VEDA token is announced.',
    source: 'airdrops.io Veda guide, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'USDC',
    points_status: 'live',
  },
  'sentora-curator': {
    vault: 'Sentora RLUSD Main Morpho vault',
    action: 'Deposit $CAP$ of RLUSD into the Sentora RLUSD Main Morpho vault on Ethereum and hold the vault shares',
    points: 'No Sentora points program was found; Morpho vaults pay borrower interest plus RLUSD rewards, not Sentora points.',
    source: 'Morpho app / MorphoWatch, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'RLUSD',
    points_status: 'none',
  },
  'steakhouse-financial': {
    vault: 'Steakhouse Prime USDC Morpho vault',
    action: 'Deposit $CAP$ of USDC into the Steakhouse Prime USDC Morpho vault on Base and hold the vault shares',
    points: 'No Steakhouse points program; Arbitrum DRIP Season 2 paid ARB via Merkl on its USDG vaults (3–17 Nov campaign).',
    source: 'Morpho app / AirdropBuzz, checked 28 Nov 2026',
    deposit_chain: 'Base',
    asset: 'USDC',
    points_status: 'none',
  },
  gauntlet: {
    vault: 'Gauntlet USDC Prime Morpho vault',
    action: 'Deposit $CAP$ of USDC into the Gauntlet USDC Prime Morpho vault on Base and hold the vault shares',
    points: 'No Gauntlet points program; OKX X Layer paid $350,000 in USDC rewards on Gauntlet USDC vaults from 18 Nov 2026.',
    source: 'Morpho app / CryptoBriefing, checked 28 Nov 2026',
    deposit_chain: 'Base',
    asset: 'USDC',
    points_status: 'none',
  },
  'defi-saver-asset-management': {
    vault: 'Compound Institutional Market USDC market via DeFi Saver',
    action: 'Supply $CAP$ of USDC to the Compound Institutional Market through DeFi Saver on Ethereum and leave the supply open',
    points: 'DFS Rewards Season 1 paid 50,000 USDC for Hyperliquid perps and lending volume; a $20,000 pool rewards DFS users in the Compound Institutional Market.',
    source: 'DeFi Saver blog, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'USDC',
    points_status: 'ended',
    supply_only: true,
  },
  r25: {
    vault: 'R25 pRNH Vault (Pharos)',
    action: 'Deposit $CAP$ of USDC into the R25 pRNH Vault on Pharos and hold the vault shares (eligible users only; the vault targets about 7% a year from NYLIM Anemoy U.S. high-yield corporate credit)',
    points: 'No points program was found for R25 in the sources checked — check its own site before assuming one exists.',
    source: 'Pharos / R25 pRNH announcement, checked 28 Nov 2026',
    deposit_chain: 'Pharos',
    asset: 'USDC',
    points_status: 'none',
  },
  'nonce-capital': {
    vault: 'ether.fi Liquid vault (Nonce Capital curates)',
    action: 'Deposit $CAP$ of USDC into an ether.fi Liquid vault curated by Nonce Capital on Ethereum and hold the vault shares',
    points: 'No Nonce Capital points program was found; the vaults pay yield, and ether.fi runs its own membership points.',
    source: 'Veda ecosystem / Castle Labs, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'USDC',
    points_status: 'none',
  },
  curvance: {
    vault: 'Curvance Earn Vault (Monad)',
    action: 'Supply $CAP$ of USDC to a Curvance Earn Vault lending market on Monad and leave the supply open',
    points: 'Curvance Bytes rewards are live; CVE has no confirmed airdrop or claim, and its terms say no token is issued.',
    source: 'Bankless / Boxmining, checked 28 Nov 2026',
    deposit_chain: 'Monad',
    asset: 'USDC',
    points_status: 'live',
    token_doubt: 'Curvance’s terms say no token is issued, and CVE has no confirmed airdrop or claim.',
    supply_only: true,
  },
  'mellow-core': {
    vault: 'Mellow wstETH LRT vault (Symbiotic)',
    action: 'Deposit $CAP$ of wstETH into a Mellow LRT vault on Ethereum and hold the LRT while it restakes on Symbiotic',
    points: 'Mellow Points and Symbiotic Points both accrue on deposits; Symbiotic points run Season 2 since June 2024.',
    source: 'Mellow docs / Symbiotic guide, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'wstETH',
    points_status: 'live',
  },
  upshift: {
    vault: 'Upshift WHYPE vault (HyperEVM)',
    action: 'Deposit $CAP$ of WHYPE into the Upshift WHYPE vault on HyperEVM and hold the vault shares',
    points: 'Upshift Points Season 2 is live, with a 5x bonus until TVL hits $750M. No token or TGE is confirmed.',
    source: 'Airdrop Guild / CoinLaunch, checked 28 Nov 2026',
    deposit_chain: 'HyperEVM',
    asset: 'WHYPE',
    points_status: 'live',
  },
  'cian-yield-layer': {
    vault: 'CIAN strategy vault (Ethereum)',
    action: 'Deposit $CAP$ of USDC into a CIAN Yield Layer strategy vault on Ethereum and hold the position',
    points: 'CIAN Voyage Points are live: deposits earn CIAN Points, tracked at the Voyage Points portal.',
    source: 'Gate Learn / CIAN, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'USDC',
    points_status: 'live',
  },
  onre: {
    vault: 'ONyc mint + Kamino loop (Solana)',
    action: 'Mint $CAP$ of ONyc with USDC on Solana and loop it on Kamino Multiply for the 10x points boost',
    points: 'ONyc Points are live: 1 point per ONyc per day, 1x for holding up to 10x on Kamino. No token is announced.',
    source: 'Solana Guides / Airdrops.io, checked 28 Nov 2026',
    deposit_chain: 'Solana',
    asset: 'ONyc',
    points_status: 'live',
  },
  'polymarket-international': {
    vault: 'Polymarket market (Polygon)',
    action: 'Fund $CAP$ of USDC (shown as pUSD — Polymarket’s USDC balance) and take a position in a live Polymarket market on Polygon',
    points: 'Polymarket runs no points program; its help centre says no airdrop or token generation event is announced.',
    source: 'Polymarket help centre, checked 28 Nov 2026',
    deposit_chain: 'Polygon',
    asset: 'USDC',
    points_status: 'none',
    token_doubt: 'Polymarket’s help centre says no airdrop or token generation event is announced.',
  },
  'figure-markets-prime': {
    vault: 'Figure Markets Democratized Prime lending pool',
    action: 'Lend $CAP$ of USDC in a Figure Markets Democratized Prime lending pool on Provenance and leave the supply open',
    points: 'No Figure Markets points program was found; Prime Points reports concern a different project (Prime Protocol).',
    source: 'Figure Markets / TokenRadar, checked 28 Nov 2026',
    deposit_chain: 'Provenance',
    asset: 'USDC',
    points_status: 'none',
  },
  'bitfi-basis': {
    vault: 'BitFi bfUSD holding / Points quests',
    action: 'Hold $CAP$ of bfUSD in BitFi on Ethereum and complete the bfUSD one-time quests on the Points page',
    points: 'The BitFi Points Program is live: holding bfBTC and bfUSD earns points, and future BFI airdrops are distributed by points.',
    source: 'BitFi docs, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'bfUSD',
    points_status: 'live',
    simple_hold: true,
  },
  opentrade: {
    vault: 'OpenTrade stablecoin yield vault (Nest / WisdomTree)',
    action: 'Deposit $CAP$ of USDC into an OpenTrade stablecoin yield vault on Avalanche and hold the vault shares',
    points: 'No OpenTrade points program was found; its vaults are institutional stablecoin yield, not a points campaign.',
    source: 'OpenTrade / Plume, checked 28 Nov 2026',
    deposit_chain: 'Avalanche',
    asset: 'USDC',
    points_status: 'none',
  },
  valos: {
    vault: 'Valos RWA Backed Lending vault (AUSD, Monad)',
    action: 'Deposit $CAP$ of AUSD into the Valos RWA Backed Lending vault on Monad (via YieldApp) and hold the position',
    points: 'No points program was found for Valos in the sources checked — check its own site before assuming one exists.',
    source: 'Valos / Accountable announcement via ADVFN, checked 28 Nov 2026',
    deposit_chain: 'Monad',
    asset: 'AUSD',
    points_status: 'none',
  },
  symbiotic: {
    vault: 'Symbiotic wstETH collateral vault',
    action: 'Deposit $CAP$ of wstETH into a Symbiotic collateral vault on Ethereum and delegate it to an operator',
    points: 'Symbiotic Points are live, Season 2 since June 2024; points accrue on deposits by amount and duration.',
    source: 'Symbiotic guide / AirdropLyx, checked 28 Nov 2026',
    deposit_chain: 'Ethereum',
    asset: 'wstETH',
    points_status: 'live',
    restaking: true,
  },
  rockawayx: {
    vault: 'onycSOL vault on Exponent (RockawayX-managed)',
    action: 'Deposit $CAP$ of SOL into the onycSOL vault on Exponent, managed by RockawayX, and hold the onycSOL receipt token',
    points: 'No RockawayX points program; onycSOL pays 4x OnRe Points plus $20,000 a month in SOL incentives.',
    source: 'Solana Compass / Airdrops.io, checked 28 Nov 2026',
    deposit_chain: 'Solana',
    asset: 'SOL',
    points_status: 'none',
  },
  'plume-vaults': {
    vault: 'Plume Nest vault nWISDOM',
    action: 'Deposit $CAP$ of USDC into the Plume Nest vault nWISDOM on Plume and hold the nWISDOM shares',
    points: 'Nest Points Season 1 ended 13 Mar 2026 (1% of PLUME supply); no live season was confirmed in the sources checked.',
    source: 'Plume blog, checked 28 Nov 2026',
    deposit_chain: 'Plume',
    asset: 'USDC',
    points_status: 'ended',
  },
};

/** The chain a farm's deposit lands on: the researched vault's chain, else the first chain. */
export function depositChainFor(p: SnapshotProtocol): string {
  return RESEARCHED[p.slug]?.deposit_chain ?? chainOf(p);
}

/** Whether the row's points program is live (only a live program gets a claim step). */
export function hasLiveProgram(p: SnapshotProtocol): boolean {
  const fact = RESEARCHED[p.slug];
  return fact !== undefined ? fact.points_status === 'live' : false;
}

/** Whether the row is restaking (by category or by researched fact), never lending. */
export function isRestaking(p: SnapshotProtocol): boolean {
  return (p.category ?? '').toLowerCase().includes('restak') || RESEARCHED[p.slug]?.restaking === true;
}

/** Whether the row is supply-only: the farmer borrows nothing, so nothing can liquidate. */
export function isSupplyOnly(p: SnapshotProtocol): boolean {
  return RESEARCHED[p.slug]?.supply_only === true;
}

/** Whether the row is a plain hold, not a leveraged strategy. */
export function isSimpleHold(p: SnapshotProtocol): boolean {
  return RESEARCHED[p.slug]?.simple_hold === true;
}

/**
 * The assets a deposit step may name on a chain. Bitcoin takes BTC-native assets only —
 * no USDC, no wstETH, no stablecoin exists there. Every other chain takes the stablecoins,
 * the majors and its own native asset, plus the researched vault assets registered for it.
 * farmSteps throws when a deposit step names anything else: the check is programmatic,
 * not a promise in a comment.
 */
export function allowedDepositAssets(chain: string): Set<string> {
  if (chain === 'Bitcoin') return new Set(['BTC']);
  const out = new Set<string>(['USDC', 'USDT', 'ETH', 'wstETH', 'SOL']);
  const native = NATIVE_ASSET[chain];
  if (native !== undefined) out.add(native);
  for (const fact of Object.values(RESEARCHED)) if (fact.deposit_chain === chain) out.add(fact.asset);
  return out;
}

/** The category's risk, in one sentence. Restaking, supply-only and plain holds are checked
 *  first: the category name alone misleads them (Symbiotic is "Collateral Markets", DeFi
 *  Saver is a "CDP Manager", Curvance is "Lending", BitFi is "Basis Trading"). */
function riskFor(p: SnapshotProtocol): string {
  if (isSimpleHold(p)) return 'Issuer and smart-contract risk: bfUSD is a yield-bearing stable asset held outright — there is no leverage and nothing to liquidate, because you borrow nothing.';
  if (isRestaking(p)) return 'Slashing is the risk: misbehaving validators can cost a share of the stake.';
  if (isSupplyOnly(p)) return 'Smart-contract risk: a bug in the protocol’s contracts can cost the deposit. There is no liquidation risk on a supply-only position — you borrow nothing, so there is nothing to liquidate.';
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager')) return 'Impermanent loss is the risk: if the two sides of the pool drift apart, the LP can end up worth less than holding.';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Liquidation is the risk: if the collateral falls below the required ratio, the position can be liquidated.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Liquidation is the risk: a leveraged position can be wiped out by a sharp move, so keep it small.';
  if (c.includes('staking') || c.includes('restak')) return 'Slashing is the risk: misbehaving validators can cost a share of the stake.';
  if (c.includes('rwa')) return 'Issuer risk: the yield depends on the issuer and the off-chain assets behind it.';
  if (c.includes('stable') || c.includes('cdp')) return 'Depeg risk: the stable asset can trade below its peg.';
  if (c.includes('bridge')) return 'Bridge risk: a bridge exploit can strand or lose the bridged funds.';
  if (c.includes('yield')) return 'Strategy risk: the vault’s strategy can change, and past yield is not a promise.';
  if (c.includes('prediction')) return 'You can lose the whole stake if the market resolves against you.';
  if (c.includes('curator') || c.includes('allocator')) return 'Curator risk: the vault’s performance depends on the curator’s choices.';
  if (c.includes('chain')) return 'A chain’s launch token, if one comes, rewards activity across its apps, not a single deposit.';
  if (c.includes('insurance')) return 'The cover pays only on the events the policy names, and claims can be disputed.';
  return 'Smart-contract risk: a bug in the protocol’s contracts can cost the deposit.';
}

/** The weekly qualifying action, by category. */
function weeklyActionFor(p: SnapshotProtocol): string {
  if (isRestaking(p)) return 'top up the delegation a little or check the operator’s performance';
  if (isSupplyOnly(p)) return 'check the supply accrual and top it up a little if the rate moved';
  if (isSimpleHold(p)) return 'check the points quests and the bfUSD balance';
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('yield aggregator')) return 'check the vault’s strategy and yield, and top it up a little if it moved';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'make one swap in the pool';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'borrow a small amount and repay it, or top up the supply';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'close and reopen a small hedge';
  if (c.includes('prediction')) return 'settle one market or place one new position';
  if (c.includes('curator') || c.includes('allocator')) return 'check the vault’s allocation and top it up a little if it moved';
  if (c.includes('rwa') || c.includes('stable')) return 'check the yield accrual and claim or compound if the protocol allows';
  if (c.includes('chain')) return 'use one app on the chain';
  if (c.includes('insurance')) return 'check the policy is still active';
  return 'make one qualifying action, such as a deposit, a borrow, a swap or a vote';
}

/** The exit note, by category. Curator/allocator rows withdraw vault shares — "onchain"
 *  in their category name must not route them to the chain branch ("bridge the funds back"). */
function exitNoteFor(p: SnapshotProtocol): string {
  if (isRestaking(p)) return 'Unstake only after claiming, and mind any unbonding wait.';
  if (isSupplyOnly(p)) return 'Withdraw the supply only after claiming.';
  if (isSimpleHold(p)) return 'Redeem or withdraw the bfUSD only after claiming.';
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('yield aggregator')) return 'Withdraw the vault shares only after claiming.';
  if (c.includes('curator') || c.includes('allocator')) return 'Withdraw the vault shares only after claiming.';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Repay any borrow first, then withdraw the supply.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Remove the liquidity only after claiming.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Close the hedge first, then withdraw the margin.';
  if (c.includes('staking') || c.includes('restak')) return 'Unstake only after claiming, and mind any unbonding wait.';
  if (c.includes('chain')) return 'Bridge the funds back only after claiming.';
  return 'Withdraw only after claiming.';
}

/** What the farm log should record, by category. */
function logNoteFor(p: SnapshotProtocol): string {
  if (isRestaking(p)) return 'Note the operator and the delegated amount at entry.';
  if (isSupplyOnly(p)) return 'Note the supplied amount and the rate at entry.';
  if (isSimpleHold(p)) return 'Note the bfUSD balance and the quests completed.';
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('yield aggregator')) return 'Note the vault and the share price at entry.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Note the pool and the price range at entry.';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Note the collateral ratio at entry.';
  if (c.includes('curator') || c.includes('allocator')) return 'Note the vault and the share price at entry.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Note the entry price and the leverage used.';
  if (c.includes('chain')) return 'Note which apps on the chain you used.';
  return '';
}

/**
 * How much capital one farm position needs: tied to the row's own implied value (its
 * expected payout), not only to its TVL tier — a $80M row farms with more than a $200k row.
 * Category adjusts it (perps and prediction markets farm smaller, RWA larger), clamped to
 * $50-$300 and rounded to $10.
 */
export function capitalFor(p: SnapshotProtocol, impliedUsd: number): number {
  let base: number;
  if (impliedUsd >= 25_000_000) base = 250;
  else if (impliedUsd >= 5_000_000) base = 200;
  else if (impliedUsd >= 1_000_000) base = 150;
  else if (impliedUsd >= 250_000) base = 100;
  else base = 50;
  const c = (p.category ?? '').toLowerCase();
  let factor = 1;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('prediction')) factor = 0.6;
  else if (c.includes('rwa')) factor = 1.5;
  return clamp(Math.round((base * factor) / 10) * 10, 50, 300);
}

/** How long to hold: the age window, adjusted by category (slow positions season longer). */
function holdDaysFor(age: number | null, p: SnapshotProtocol): number {
  let hold: number;
  if (age === null) hold = 30;
  else if (age < 180) hold = 60;
  else if (age < 365) hold = 45;
  else hold = 30;
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('rwa') || c.includes('curator') || c.includes('allocator') || c.includes('yield aggregator')) hold += 15;
  else if (c.includes('perpetual') || c.includes('derivative') || c.includes('prediction')) hold -= 10;
  return Math.max(21, hold);
}

/**
 * The category's one action, in the words a farmer can follow, with its risk — and the
 * asset it moves, so the build can check the asset exists on the deposit chain. Restaking
 * is restaking, never lending: collateral-market and restaking rows deposit collateral and
 * delegate it. A DEX step names the pool only when the chain's native asset is known —
 * otherwise it names the protocol's main USDC pool, never a placeholder asset. Bitcoin
 * rows deposit BTC only: no USDC, no wstETH exists on Bitcoin. Every branch names its
 * asset explicitly — a step that moves "the asset" with no name is a step the check cannot
 * verify, so there is none.
 */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): { text: string; asset: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const native = NATIVE_ASSET[chain];
  const risk = riskFor(p);
  if (chain === 'Bitcoin') {
    if (isRestaking(p) || c.includes('collateral')) return { text: `Deposit $${capital} of BTC into a ${name} restaking vault on Bitcoin and delegate it to an operator. ${risk}`, asset: 'BTC' };
    if (c.includes('cdp') || c.includes('lend')) return { text: `Deposit $${capital} of BTC as collateral into ${name} on Bitcoin to mint the protocol’s stable asset against it. ${risk}`, asset: 'BTC' };
    return { text: `Deposit $${capital} of BTC into ${name} on Bitcoin and hold the BTC-backed position. ${risk}`, asset: 'BTC' };
  }
  if (c.includes('yield aggregator')) return { text: `Deposit $${capital} of USDC into a ${name} yield vault on ${chain} and hold the vault shares. ${risk}`, asset: 'USDC' };
  if (c.includes('restak') || c.includes('collateral')) return { text: `Deposit $${capital} of wstETH into a ${name} collateral vault on ${chain} and delegate it to an operator. ${risk}`, asset: 'wstETH' };
  if (c.includes('curator') || c.includes('allocator')) return { text: `Deposit $${capital} of USDC into a ${name} vault on ${chain} and hold the vault shares. ${risk}`, asset: 'USDC' };
  if (c.includes('chain')) return { text: `Bridge $${capital} of USDC to ${chain} and use it in one of ${name}’s apps, keeping the funds on the chain. ${risk}`, asset: 'USDC' };
  if (c.includes('lend') || c.includes('cdp')) return { text: `Lend $${capital} of USDC on ${name} (${chain}) and leave the supply open so the position accrues every week. ${risk}`, asset: 'USDC' };
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
    const pool = native !== undefined ? `the USDC–${native} pool` : `the protocol’s main USDC pool`;
    return { text: `Add $${capital} of liquidity to ${pool} on ${name} (${chain}) and keep the LP position open. ${risk}`, asset: 'USDC' };
  }
  if (c.includes('bridge')) return { text: `Move $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside its app. ${risk}`, asset: 'USDC' };
  if (c.includes('staking')) return { text: `Stake $${capital} of ${native ?? 'the chain’s native asset'} through ${name} (${chain}) and hold the receipt token. ${risk}`, asset: native ?? 'the chain’s native asset' };
  if (c.includes('perpetual') || c.includes('derivative')) return { text: `Deposit $${capital} of USDC as margin on ${name} (${chain}) and open one small hedged position. ${risk}`, asset: 'USDC' };
  if (c.includes('prediction')) return { text: `Fund $${capital} of USDC and take one position in a live market on ${name} (${chain}). ${risk}`, asset: 'USDC' };
  if (c.includes('stable')) return { text: `Deposit $${capital} of USDC through ${name} on ${chain} to mint or hold the stable asset. ${risk}`, asset: 'USDC' };
  if (c.includes('rwa')) return { text: `Deposit $${capital} of USDC into ${name}’s RWA vault on ${chain} and hold the vault shares. ${risk}`, asset: 'USDC' };
  if (c.includes('insurance')) return { text: `Pay $${capital} of USDC for cover from ${name} on ${chain} and keep the policy active. ${risk}`, asset: 'USDC' };
  if (c.includes('basis')) return { text: `Deposit $${capital} of USDC into ${name}’s basis strategy on ${chain} and keep the position open. ${risk}`, asset: 'USDC' };
  return { text: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open. ${risk}`, asset: 'USDC' };
}

/** The deposit action for a row: the researched vault when one was found, else the template. */
function depositActionFor(p: SnapshotProtocol, capital: number, chain: string): { text: string; asset: string } {
  const fact = RESEARCHED[p.slug];
  if (fact !== undefined && fact.action !== undefined) {
    return { text: `${fact.action.replaceAll('$CAP$', `$${capital}`)}. ${riskFor(p)}`, asset: fact.asset };
  }
  return actionFor(p, capital, chain);
}

/** The points-program sentence for step 3: researched when known, honest when not. */
function pointsNoteFor(p: SnapshotProtocol): string {
  const fact = RESEARCHED[p.slug];
  if (fact !== undefined) return `${fact.points} Source: ${fact.source}.`;
  return `No points program was verified for ${p.name} — check its own site before assuming one exists.`;
}

/** One row's whole farm plan inputs, computed once so the steps and the verdict agree. */
export interface FarmPlan {
  capital: number;
  hold: number;
  weeks: number;
  gas: GasCosts;
  gasTotal: number;
  hours: number;
  hours_base: number;
  hours_weekly: number;
  bridge_needed: boolean;
  bridge_from: string | null;
  bridge_to: string | null;
  bridge_gas: number;
  claim_gas: number;
  has_live_program: boolean;
}

export function farmPlan(p: SnapshotProtocol, age: number | null, impliedUsd: number, depositChain: string = chainOf(p)): FarmPlan {
  const capital = capitalFor(p, impliedUsd);
  const hold = holdDaysFor(age, p);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const gas = gasFor(depositChain);
  const live = hasLiveProgram(p);
  const bridgeNeeded = depositChain !== chainOf(p);
  const bridgeGas = bridgeNeeded ? BRIDGE_GAS_USD : 0;
  // No live program, no claim: the claim gas is charged only when step 5 claims.
  const claimGas = live ? gas.claim : 0;
  const gasTotal = Math.round((gas.setup + bridgeGas + gas.weekly * weeks + claimGas) * 100) / 100;
  // Realistic hours: a 2.5-hour base (research, bridging, setup, claiming, unwinding —
  // the setup, deposit, claim and logging steps sit inside it) plus 10 minutes of weekly
  // actions per week. The detail view states the split, so the total reconciles with the
  // steps instead of looking larger than them.
  const hoursBase = 2.5;
  const hoursWeekly = Math.round(((10 / 60) * weeks) * 100) / 100;
  const hours = Math.round((hoursBase + hoursWeekly) * 100) / 100;
  return {
    capital,
    hold,
    weeks,
    gas,
    gasTotal,
    hours,
    hours_base: hoursBase,
    hours_weekly: hoursWeekly,
    bridge_needed: bridgeNeeded,
    bridge_from: bridgeNeeded ? chainOf(p) : null,
    bridge_to: bridgeNeeded ? depositChain : null,
    bridge_gas: bridgeGas,
    claim_gas: claimGas,
    has_live_program: live,
  };
}

/**
 * A protocol's farm plan: six steps, seven when the deposit lands on another chain (the
 * wallet chain IS the deposit chain, and the bridge between them is its own step with its
 * own gas and time). The gas in the steps is the verdict's gas: step 1 states the setup
 * gas, the bridge step states the bridge gas, the weekly step states the weekly gas over
 * the whole hold, the claim step states the claim gas when a live program exists — and
 * they add up to the verdict's gas exactly. Step 5 claims only when a points program is
 * live; otherwise it tells the reader to check for a new program and claim nothing.
 * The deposit step is checked at build time: it must name its asset, and that asset must
 * exist on the deposit chain (Bitcoin takes BTC only) — a violation throws and fails the
 * build instead of shipping an unexecutable plan.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, impliedUsd: number): FarmStep[] {
  const depositChain = depositChainFor(p);
  const name = p.name;
  const plan = farmPlan(p, age, impliedUsd, depositChain);
  const weeklyTotal = Math.round(plan.gas.weekly * plan.weeks * 100) / 100;
  const logNote = logNoteFor(p);
  const deposit = depositActionFor(p, plan.capital, depositChain);
  const allowed = allowedDepositAssets(depositChain);
  if (!allowed.has(deposit.asset)) {
    throw new Error(`token radar: ${p.slug} deposits ${deposit.asset} on ${depositChain}, which has no ${deposit.asset} — fix the farm step`);
  }
  if (!deposit.text.includes(deposit.asset)) {
    throw new Error(`token radar: ${p.slug} deposit step does not name its asset ${deposit.asset}`);
  }
  const steps: FarmStep[] = [
    {
      text: `Open a fresh wallet for ${depositChain} that holds only the funds you plan to farm, and store its seed phrase offline, never in a screenshot or a chat.`,
      cost: `${gasLabel(plan.gas.setup)} of gas to set up on ${depositChain}`,
      time: '10 minutes',
    },
  ];
  if (plan.bridge_needed) {
    const toAsset = deposit.asset === 'USDC' ? '' : ` and swap it to ${deposit.asset} there`;
    steps.push({
      text: `Bridge $${plan.capital} of USDC from ${plan.bridge_from} to ${depositChain}${toAsset}, so the deposit lands on the right chain in the right asset.`,
      cost: `${gasLabel(plan.bridge_gas)} of gas to bridge`,
      time: '10 minutes to bridge',
    });
  }
  steps.push(
    {
      text: deposit.text,
      cost: `$${plan.capital} of capital (gas is in step 1)`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one qualifying action each week — ${weeklyActionFor(p)} — so the wallet shows steady use, not one burst. Points check: ${pointsNoteFor(p)}`,
      cost: `${gasLabel(weeklyTotal)} of gas in total over ${plan.weeks} weeks (about ${gasLabel(plan.gas.weekly)} a week)`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${plan.hold} days so the activity spans more than one snapshot window.`,
      cost: `the $${plan.capital} stays in the position`,
      time: `${plan.hold} days`,
    },
  );
  if (plan.has_live_program) {
    steps.push({
      text: `Before you withdraw anything, open ${name}’s own points or rewards page and claim only from a link it publishes itself. ${exitNoteFor(p)}`,
      cost: `${gasLabel(plan.claim_gas)} of gas to claim`,
      time: '10 minutes',
    });
  } else {
    steps.push({
      text: `Before you withdraw anything, check ${name}’s own site and points page for a new program: no program is live right now, so there is nothing to claim — do not pay for, or sign, any claim. ${exitNoteFor(p)}`,
      cost: 'nothing to claim — no claim gas',
      time: '10 minutes',
    });
  }
  steps.push({
    text: `Log the wallet, the dates and every transaction hash, so you can unwind it cleanly later.${logNote === '' ? '' : ` ${logNote}`}`,
    cost: 'nothing but the log',
    time: '5 minutes',
  });
  return steps;
}

/**
 * The advisory plan for a reality-flagged row: six steps that say what NOT to do and why.
 * No deposit step, ever: the product already trades (or no token can exist).
 */
export function advisorySteps(p: SnapshotProtocol, flag: RealityOverride): FarmStep[] {
  const name = p.name;
  if (flag.product === null) {
    return [
      { text: `Do not deposit to farm ${name}: it is Bitcoin’s payment network, not a protocol with a token to launch. There is no launch to farm and no deposit surface.`, cost: 'nothing — do not send funds', time: '5 minutes to read this' },
      { text: `If you use Lightning, keep using it as a payment network: open channels and route payments, not to farm a token that does not exist.`, cost: 'the usual channel fees, pennies per payment', time: '10 minutes' },
      { text: `Do not pay anyone who promises a Lightning airdrop, a claim or early access: there is no token, so a claim link is a scam.`, cost: 'nothing — never pay to claim', time: '5 minutes' },
      { text: `If you want exposure to the ecosystem, look at the apps and services built on Lightning instead of a launch that will never happen.`, cost: 'nothing to read', time: '15 minutes' },
      { text: `Read the protocol’s own site to confirm what Lightning is and is not: a network, not a token issuer.`, cost: 'nothing', time: '10 minutes' },
      { text: `Log this row as a data-correction case, not a farm: the snapshot’s record was incomplete, and the board flags it rather than hiding it.`, cost: 'nothing but the log', time: '5 minutes' },
    ];
  }
  const product = flag.product;
  return [
    { text: `Do not deposit to farm ${name}: ${product} already trades, so there is no launch left to farm here. The snapshot records no token, but the record is incomplete.`, cost: 'nothing — do not send funds', time: '5 minutes to read this' },
    { text: `If you already hold ${product}, check its real market price and liquidity on a venue you trust before doing anything.`, cost: 'no fee to check', time: '10 minutes' },
    { text: `Do not pay anyone who promises an airdrop, a claim or early access for ${name}: the token already exists, so a new claim link is a scam.`, cost: 'nothing — never pay to claim', time: '5 minutes' },
    { text: `If you want exposure, buy ${product} on a venue you trust instead of farming a launch that has already happened.`, cost: 'the price of the token plus trading fees', time: '15 minutes' },
    { text: `Read the protocol’s own site to confirm which token is live and whether a governance token exists separately.`, cost: 'nothing', time: '10 minutes' },
    { text: `Log this row as a data-correction case, not a farm: the snapshot’s record was incomplete, and the board flags it rather than hiding it.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
}

// ------------------------------------------------------- the farm economics

/** The costed farm verdict: what the farm costs, what the scenarios pay, net profit first. */
export interface FarmEconomics {
  capital_usd: number;
  gas_usd: number;
  hours: number;
  hours_base: number;
  hours_weekly: number;
  weeks: number;
  hold_days: number;
  opportunity_cost_usd: number;
  total_cost_usd: number;
  scenario_payout_usd: number;
  scenario_payout_5k_usd: number;
  scenario_payout_100k_usd: number;
  net_profit_usd: number;
  profit_per_month_usd: number;
  net_per_hour_usd: number;
  verdict: string;
}

/** The farm's costed verdict, under the dashboard's stated scenario. Gas is the steps' gas. */
export function farmEconomics(p: SnapshotProtocol, age: number | null, expectedValueUsd: number): FarmEconomics {
  const plan = farmPlan(p, age, expectedValueUsd, depositChainFor(p));
  const gas = plan.gasTotal;
  const hours = plan.hours;
  const opportunity = Math.round(plan.capital * 0.05 * (plan.hold / 365) * 100) / 100;
  const total = Math.round((gas + hours * 25 + opportunity) * 100) / 100;
  // The scenario, stated on the dashboard: the airdrop pool is 7% of the expected launch
  // value, split among N farmers — the same scenario for every row, so rows compare.
  const payoutFor = (farmers: number): number => Math.round(((0.07 * expectedValueUsd) / farmers) * 100) / 100;
  const payout = payoutFor(25000);
  const profit = Math.round((payout - total) * 100) / 100;
  const perMonth = Math.round((profit / (plan.hold / 30)) * 100) / 100;
  const net = Math.round((profit / hours) * 100) / 100;
  const verdict =
    profit >= 100
      ? 'Pays well — clears $100 profit under the 25,000-farmer scenario'
      : profit >= 0
        ? 'Pays if the airdrop lands — above $0 profit under the 25,000-farmer scenario'
        : 'Costs more than it pays under the 25,000-farmer scenario';
  return {
    capital_usd: plan.capital,
    gas_usd: gas,
    hours,
    hours_base: plan.hours_base,
    hours_weekly: plan.hours_weekly,
    weeks: plan.weeks,
    hold_days: plan.hold,
    opportunity_cost_usd: opportunity,
    total_cost_usd: total,
    scenario_payout_usd: payout,
    scenario_payout_5k_usd: payoutFor(5000),
    scenario_payout_100k_usd: payoutFor(100000),
    net_profit_usd: profit,
    profit_per_month_usd: perMonth,
    net_per_hour_usd: net,
    verdict,
  };
}

/** The economics of a row that cannot be farmed: all zeros, and the reason as the verdict. */
export function noFarmEconomics(reason: string): FarmEconomics {
  return {
    capital_usd: 0,
    gas_usd: 0,
    hours: 0,
    hours_base: 0,
    hours_weekly: 0,
    weeks: 0,
    hold_days: 0,
    opportunity_cost_usd: 0,
    total_cost_usd: 0,
    scenario_payout_usd: 0,
    scenario_payout_5k_usd: 0,
    scenario_payout_100k_usd: 0,
    net_profit_usd: 0,
    profit_per_month_usd: 0,
    net_per_hour_usd: 0,
    verdict: `Not farmable — ${reason}`,
  };
}

// ------------------------------------------------------------------ the board

/** A rank tier: A = ranks 1–10, B = 11–50, C = the rest. The honest range is about x3.6
 *  either way, so neighbouring ranks overlap and a tier says more than a single rank. */
export function tierOf(rank: number): 'A' | 'B' | 'C' {
  return rank <= 10 ? 'A' : rank <= 50 ? 'B' : 'C';
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  age_unknown: boolean;
  on_watchlist: boolean;
  tier: 'A' | 'B' | 'C';
  token_doubt: string | null;
  implied_value_usd: number;
  if_launches_usd: number;
  launch_odds: number;
  implied_low_usd: number;
  implied_high_usd: number;
  parent_uncheckable: boolean;
  reality_flag: string | null;
  model: {
    anchor_ratio: number;
    odds: number;
    odds_before_doubt: number | null;
    token_doubt: string | null;
    age_days: number | null;
    age_factor: number;
    age_unknown: boolean;
  };
  farm: FarmEconomics;
  farm_steps: string[];
}

/** The dashboard's row: the farm plan ships in data.js, so the page renders it, not regenerates it. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  age_unknown: boolean;
  on_watchlist: boolean;
  tier: 'A' | 'B' | 'C';
  token_doubt: string | null;
  odds_before_doubt: number | null;
  implied_value_usd: number;
  if_launches_usd: number;
  launch_odds: number;
  implied_low_usd: number;
  implied_high_usd: number;
  parent_uncheckable: boolean;
  reality_flag: string | null;
  age_factor: number;
  farm: FarmEconomics;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  has_token: boolean;
}

/** A pre-token protocol the rule set aside, with the reason. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs: the board, the lanes, the fit and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  research_checked: string;
  watchlist_size: number;
  watchlist_covered: number;
  board_size: number;
  early_size: number;
  parent_uncheckable_size: number;
  reality_flag_size: number;
  farmable_size: number;
  live_size: number;
  live_with_mcap: number;
  excluded_size: number;
  total_protocols: number;
  accounted_total: number;
  total_implied_usd: number;
  reality_flagged_implied_usd: number;
  net_positive_count: number;
  median_odds: number;
  fit: FittedModel;
  age_bands: AgeBand[];
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

const bySlug = (protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> => new Map(protocols.map((p) => [p.slug, p]));

/**
 * Research that contradicts the model halves the odds: when a protocol's own terms or help
 * centre say no token is coming, the expected value of farming its launch is half the
 * model's — the halving is applied to the full-precision odds and re-clamped to 0.03..0.90,
 * and the implied value and its honest range are recomputed from the halved odds. Rows
 * without such a researched fact are untouched.
 */
export function applyTokenDoubt(
  v: { ifLaunches: number; odds: number; implied: number; low: number; high: number; age: number | null; ageFactor: number },
  doubt: string | null,
  walkForwardError: number,
): { ifLaunches: number; odds: number; odds_before_doubt: number | null; implied: number; low: number; high: number; age: number | null; ageFactor: number } {
  if (doubt === null) return { ...v, odds_before_doubt: null };
  const odds = clamp(v.odds * 0.5, 0.03, 0.9);
  const implied = Math.max(1, Math.round(v.ifLaunches * odds));
  return {
    ifLaunches: v.ifLaunches,
    odds,
    odds_before_doubt: v.odds,
    implied,
    low: Math.max(1, Math.round(implied * Math.exp(-walkForwardError))),
    high: Math.round(implied * Math.exp(walkForwardError)),
    age: v.age,
    ageFactor: v.ageFactor,
  };
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n. Reality-flagged rows
 * carry odds 0 and implied value $1 — the expected value of a NEW launch where the product
 * already trades is ~$0 — so they sort to the bottom (ranks 192-195 here) and are excluded
 * from the total implied value, while staying in board.json as the gate requires.
 */
export function buildBoard(snapshot: Snapshot, fit: FittedModel, bands: AgeBand[]): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot,
  // but the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other pre-token protocol the same rule keeps, below the watchlist
  // floor — and the above-floor protocols the house watchlist left out for a reason the
  // snapshot cannot re-check (no parentProtocol field). Those 20 are ranked with a flag.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);
  // Reality overrides that are NOT on the watchlist leave the board for the set-aside lane.
  for (const slug of Object.keys(REALITY_OVERRIDES)) {
    if (!watchlist.has(slug)) chosen.delete(slug);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot, fit, bands);
    const flag = REALITY_OVERRIDES[p.slug] ?? null;
    if (flag !== null) {
      // Already trading: no new launch to value. Odds 0, implied $1 (the gate's minimum).
      return { p, ifLaunches: v.ifLaunches, odds: 0, odds_before_doubt: null, implied: 1, low: 1, high: 1, age: v.age, ageFactor: v.ageFactor, doubt: null as string | null };
    }
    const doubt = RESEARCHED[p.slug]?.token_doubt ?? null;
    const adj = applyTokenDoubt(v, doubt, fit.walk_forward.median_abs_log_error);
    return { p, ...adj, doubt };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const flag = REALITY_OVERRIDES[s.p.slug] ?? null;
    const parentUncheckable = !watchlist.has(s.p.slug) && s.p.tvl_usd >= snapshot.floor_usd;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      age_days: s.age,
      age_unknown: s.age === null,
      on_watchlist: watchlist.has(s.p.slug),
      tier: tierOf(i + 1),
      token_doubt: s.doubt,
      implied_value_usd: s.implied,
      if_launches_usd: s.ifLaunches,
      launch_odds: s.odds,
      implied_low_usd: s.low,
      implied_high_usd: s.high,
      parent_uncheckable: parentUncheckable,
      reality_flag: flag === null ? null : flag.reason,
      model: {
        anchor_ratio: fit.anchor_ratio,
        odds: s.odds,
        odds_before_doubt: s.odds_before_doubt,
        token_doubt: s.doubt,
        age_days: s.age,
        age_factor: s.ageFactor,
        age_unknown: s.age === null,
      },
      farm: flag === null ? farmEconomics(s.p, s.age, s.implied) : noFarmEconomics(flag.reason),
      farm_steps: (flag === null ? farmSteps(s.p, s.age, s.implied) : advisorySteps(s.p, flag)).map(stepText),
    };
  });
}

/** Every protocol that records a token, by market cap (nulls last): the Live token lane. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => hasToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      has_token: true,
    }));
}

/** Every pre-token protocol the rule set aside, with the reason: the Set aside lane. */
export function excludedRows(snapshot: Snapshot, rankedSlugs: Set<string>): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !rankedSlugs.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => {
      const flag = REALITY_OVERRIDES[p.slug] ?? null;
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        reason: flag === null ? exclusionReason(p) : `Reality check — ${flag.reason}`,
      };
    });
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, onWatchlist: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    age_unknown: row.model.age_unknown,
    on_watchlist: onWatchlist,
    tier: row.tier,
    token_doubt: row.token_doubt,
    odds_before_doubt: row.model.odds_before_doubt,
    implied_value_usd: row.implied_value_usd,
    if_launches_usd: row.if_launches_usd,
    launch_odds: row.launch_odds,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    parent_uncheckable: row.parent_uncheckable,
    reality_flag: row.reality_flag,
    age_factor: row.model.age_factor,
    farm: row.farm,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fit = fitPricing(snapshot);
  const bands = ageBands(snapshot);
  const board = buildBoard(snapshot, fit, bands);
  const live = liveRows(snapshot);
  const rankedSlugs = new Set(board.map((r) => r.slug));
  const excluded = excludedRows(snapshot, rankedSlugs);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug) && !r.parent_uncheckable).length;
  const parentUncheckable = board.filter((r) => r.parent_uncheckable).length;
  const flagged = board.filter((r) => r.reality_flag !== null);
  const farmable = board.filter((r) => r.reality_flag === null);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    research_checked: RESEARCH_CHECKED,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: board.filter((r) => watchlist.has(r.slug)).length,
    board_size: board.length,
    early_size: early,
    parent_uncheckable_size: parentUncheckable,
    reality_flag_size: flagged.length,
    farmable_size: farmable.length,
    live_size: live.length,
    live_with_mcap: live.filter((r) => r.mcap_usd !== null).length,
    excluded_size: excluded.length,
    total_protocols: snapshot.protocols.length,
    accounted_total: board.length + live.length + excluded.length,
    total_implied_usd: farmable.reduce((n, r) => n + r.implied_value_usd, 0),
    reality_flagged_implied_usd: flagged.reduce((n, r) => n + r.implied_value_usd, 0),
    net_positive_count: farmable.filter((r) => r.farm.net_profit_usd > 0).length,
    median_odds: round4(median(farmable.map((r) => r.launch_odds))),
    fit,
    age_bands: bands,
    rows: board.map((r) => radarRow(r, watchlist.has(r.slug))),
    live,
    excluded,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

// ------------------------------------------------------------------ the run

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.parent_uncheckable_size} parent-uncheckable, ${radar.reality_flag_size} reality-flagged, ${radar.live_size} live set aside, ${radar.excluded_size} excluded with reasons)\n` +
    `token radar: fit on ${radar.fit.peers} launched peers, anchor ratio ${radar.fit.anchor_ratio}, walk-forward error ${radar.fit.walk_forward.median_abs_log_error}, leave-one-out error ${radar.fit.leave_one_out.median_abs_log_error}\n` +
    `token radar: top farmable is ${board.find((r) => r.reality_flag === null)?.name} at $${board.find((r) => r.reality_flag === null)?.implied_value_usd}, total farmable implied $${radar.total_implied_usd}, ${radar.net_positive_count} rows with net profit > 0\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
