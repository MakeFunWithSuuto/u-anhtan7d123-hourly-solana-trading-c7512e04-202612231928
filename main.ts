// Big Move, Then Bank It: buys the four most volatile tokens after a large market move in either direction,
// holds them for a day at a time, and goes to cash once ahead of the score a prize place usually takes.
import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';
import { SEED_CLOSES, SEED_END_MS } from './seed.ts';

const HOUR = 3_600_000;
const BOOK = ['FARTCOIN', 'POPCAT', 'WIF', 'RAY'];
/** Market index weights. JITOSOL moves with SOL, so SOL counts for both. */
const INDEX: Record<string, number> = { FARTCOIN: 1, POPCAT: 1, RAY: 1, SOL: 2, WETH: 1, WIF: 1 };

/** A signal: up 6% in 12 hours, or down 6% in 24 hours (log returns of the index). */
const RISE = { hours: 12, move: 0.06 };
const FALL = { hours: 24, move: 0.06 };
const HOLD_BARS = 24;

/** Per-token weight in basis points, bought in two orders so one entry makes 8 trades. */
const WEIGHT_BPS = 2450n;
const SLICES = 2n;
const MAX_SLIPPAGE_BPS = 200;

/** Net PnL that took 5th place in finished contests, by buy-and-hold PnL (USDC). */
const FIFTH_PLACE = [[-1589, 319], [-589, 69], [-208, 212], [179, 420], [1148, 1165], [3000, 3060]] as const;
/** Lead over that line that banks the gain, the deficit that reopens trading, and extra lead while time remains. */
const BANK_LEAD = 120;
const REOPEN_DEFICIT = 60;
const TIME_PREMIUM = 50;
const WINDOW_BARS = 72;

/** Sell everything for good this far under the equity high; the contest disqualifies at 25%. */
const STOP = 0.18;

const MIN_TRADES = 8;
const TOP_UP_BAR = 60;

/** Closes in USDC per token, by symbol and close time. */
const closes = new Map<string, Map<number, number>>();
const firstClose = new Map<string, number>();
let mode: 'waiting' | 'holding' | 'banked' | 'stopped' = 'waiting';
let enteredAt = 0;
let equityHigh = 0;
let trades = 0;

function record(symbol: string, t: number, close: number): void {
  const series = closes.get(symbol) ?? new Map<number, number>();
  series.set(t, close);
  closes.set(symbol, series);
}

/** The latest close at or before t, or the first one known when there is none. */
function closeAt(symbol: string, t: number): number | null {
  let best: [number, number] | null = null;
  let oldest: [number, number] | null = null;
  for (const [at, close] of closes.get(symbol) ?? []) {
    if (at <= t && (best === null || at > best[0])) best = [at, close];
    if (oldest === null || at < oldest[0]) oldest = [at, close];
  }
  return (best ?? oldest)?.[1] ?? null;
}

function indexReturn(now: number, hours: number): number {
  let sum = 0;
  let weight = 0;
  for (const [symbol, w] of Object.entries(INDEX)) {
    const last = closeAt(symbol, now);
    const past = closeAt(symbol, now - hours * HOUR);
    if (last === null || past === null) continue;
    sum += w * Math.log(last / past);
    weight += w;
  }
  return weight === 0 ? 0 : sum / weight;
}

/** What an even basket bought at the start would have made so far, costs included, in USDC. */
function buyAndHold(now: number): number {
  let sum = 0;
  for (const [symbol, first] of firstClose) sum += closeAt(symbol, now)! / first - 1;
  return (sum / firstClose.size) * 10_000 - 30;
}

function fifthPlace(hold: number): number {
  let i = 1;
  while (i < FIFTH_PLACE.length - 1 && hold > FIFTH_PLACE[i]![0]) i++;
  const [x0, y0] = FIFTH_PLACE[i - 1]!;
  const [x1, y1] = FIFTH_PLACE[i]!;
  return y0 + ((hold - x0) * (y1 - y0)) / (x1 - x0);
}

/** Sells whatever is held of the book, at any price: a refused exit would be worse than a poor fill. */
function sellBook(state: BarsState): OrderInput[] {
  return BOOK.flatMap((symbol): OrderInput[] => {
    const held = state.positions.get(symbol);
    return held === undefined ? [] : [{ side: 'sell', symbol, qty: held.qty, max_slippage_bps: 10_000 }];
  });
}

function buyBook(state: BarsState): OrderInput[] {
  const slice = (state.equity * WEIGHT_BPS) / 10_000n / SLICES;
  return BOOK.filter((symbol) => !state.positions.has(symbol)).flatMap((symbol) =>
    Array.from({ length: Number(SLICES) }, (): OrderInput => ({
      side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS,
    })));
}

function decide(state: BarsState): OrderInput[] {
  const equity = Number(state.equity) / 1e6;
  equityHigh = Math.max(equityHigh, equity);
  if (mode === 'stopped' || equity < equityHigh * (1 - STOP)) {
    mode = 'stopped';
    return sellBook(state);
  }

  const timeLeft = Math.max(0, WINDOW_BARS - 1 - state.seq) / WINDOW_BARS;
  const lead = equity - 10_000 - fifthPlace(buyAndHold(state.t)) - TIME_PREMIUM * Math.sqrt(timeLeft);
  if (mode === 'banked' ? lead > -REOPEN_DEFICIT : lead > BANK_LEAD) {
    mode = 'banked';
    return sellBook(state);
  }

  // Within a day-long hold only refused entries are sent again; the signal is read afresh every 24 bars.
  const age = state.seq - enteredAt;
  if (mode === 'holding' && age % HOLD_BARS !== 0) return age < 3 ? buyBook(state) : [];
  const signal = indexReturn(state.t, RISE.hours) > RISE.move || indexReturn(state.t, FALL.hours) < -FALL.move;
  if (!signal) {
    mode = 'waiting';
    return sellBook(state);
  }
  if (mode !== 'holding') enteredAt = state.seq;
  mode = 'holding';
  return buyBook(state);
}

await runBars({
  onHello(state) {
    for (const [symbol, series] of Object.entries(SEED_CLOSES)) {
      series.forEach((close, i) => {
        const t = SEED_END_MS - (series.length - 1 - i) * HOUR;
        if (t < state.hello.first_close_ms) record(symbol, t, close);
      });
    }
  },
  onBatch(state, batch) {
    trades += batch.fills.filter((f) => f.status === 'filled').length;
    for (const bar of batch.bars) {
      const close = Number(bar.c) / 10 ** state.symbols.get(bar.symbol)!.price_scale;
      record(bar.symbol, bar.t, close);
      if (!firstClose.has(bar.symbol)) firstClose.set(bar.symbol, close);
    }
    const orders = decide(state);
    if (orders.length > 0 || state.seq < TOP_UP_BAR || trades >= MIN_TRADES) return orders;
    // A quiet window can leave the bot in cash: 5 USDC buys of SOL still meet the 8-trade minimum.
    return Array.from({ length: MIN_TRADES - trades }, (): OrderInput => ({
      side: 'buy', symbol: 'SOL', notional_quote_units: 5_000_000n, max_slippage_bps: MAX_SLIPPAGE_BPS,
    }));
  },
});
