// DipSnap — washout + breakout hourly Solana trading bot.
//
// Idea (validated on the dev window, see the synthesis): in the dev window every symbol trends
// down, so buy-and-hold loses; plain 24h momentum does not persist, but sharp drops are
// usually followed by a bounce within a day. DipSnap therefore buys ONLY after a washout
// has turned: the price must first fall hard, then print a fresh short-term high with the
// RSI turning up — or be deeply oversold and stabilising — or break to a fresh 24-bar high
// on real momentum. Every position carries a tight stop (-4%) and a quick take-profit
// (+3%), so a wrong read costs little and a right one banks fast. Long only, no leverage,
// at most 4 positions, each at most a quarter of equity.
//
// Deterministic: float64 arithmetic only, no clock, no environment, no randomness. The
// same bars always produce the same orders.
//
// Entry signals (per symbol, on its bar's close; fills happen at the next bar's open):
//   A. Washout-breakout: 12-bar return <= -5% AND the close is a new 6-bar high AND
//      RSI(14) < 45 and rising.
//   B. Oversold bounce: RSI(14) < 30 AND the close rose vs the previous bar.
//   C. Momentum breakout: 24-bar return >= +4% AND the close is a new 24-bar high.
// Exit (whole position): value >= +3% over cost, or <= -4% under cost, or RSI >= 70,
//   or the close breaks below the 12-bar low, or held >= 24 bars without a profit.

import { BPS, runBars, type Bar, type BarsState, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const RSI_BARS = 14;
const WASHOUT_BARS = 12;
const WASHOUT_DROP = -0.05; // 12-bar return at or below -5%
const BREAKOUT_BARS = 6;
const MOMENTUM_BARS = 24;
const MOMENTUM_GAIN = 0.05; // 24-bar return at or above +5%
const RSI_OVERSOLD = 28;
const RSI_TURN_MAX = 45; // washout-breakout needs RSI below this and rising
const RSI_OVERBOUGHT = 70;
const TAKE_PROFIT = 103n; // value >= 103% of cost
const STOP_LOSS = 96n; // value <= 96% of cost
const MAX_HOLD_BARS = 24;
const MAX_POSITIONS = 4;
const MAX_SLIPPAGE_BPS = 100;

interface Series {
  /** Closes in arrival order (one per bar the symbol printed). */
  closes: number[];
  /** Wilder RSI state over close-to-close changes. */
  changes: number[];
  gain: number | null;
  loss: number | null;
  prevRsi: number | null;
}

const series = new Map<string, Series>();
/** Seq of the bar whose buy filled, per held symbol (from fills). */
const enteredAt = new Map<string, number>();

function getSeries(symbol: string): Series {
  let s = series.get(symbol);
  if (s === undefined) {
    s = { closes: [], changes: [], gain: null, loss: null, prevRsi: null };
    series.set(symbol, s);
  }
  return s;
}

function push(bar: Bar): void {
  const s = getSeries(bar.symbol);
  const c = Number(bar.c);
  if (s.closes.length > 0) {
    const change = c - s.closes[s.closes.length - 1]!;
    if (s.gain === null || s.loss === null) {
      s.changes.push(change);
      if (s.changes.length === RSI_BARS) {
        s.gain = s.changes.reduce((a, x) => a + (x > 0 ? x : 0), 0) / RSI_BARS;
        s.loss = s.changes.reduce((a, x) => a + (x < 0 ? -x : 0), 0) / RSI_BARS;
      }
    } else {
      s.gain = (s.gain * (RSI_BARS - 1) + (change > 0 ? change : 0)) / RSI_BARS;
      s.loss = (s.loss * (RSI_BARS - 1) + (change < 0 ? -change : 0)) / RSI_BARS;
    }
  }
  s.closes.push(c);
  if (s.closes.length > MOMENTUM_BARS + 2) s.closes.splice(0, s.closes.length - (MOMENTUM_BARS + 2));
}

function rsi(s: Series): number | null {
  if (s.gain === null || s.loss === null) return null;
  const moved = s.gain + s.loss;
  return moved === 0 ? 50 : (100 * s.gain) / moved;
}

/** Return over `n` bars back, or null without enough closes. */
function ret(s: Series, n: number): number | null {
  if (s.closes.length <= n) return null;
  const now = s.closes[s.closes.length - 1]!;
  const then = s.closes[s.closes.length - 1 - n]!;
  return now / then - 1;
}

/** True when the latest close is the highest of the last `n` closes. */
function isHigh(s: Series, n: number): boolean {
  const c = s.closes[s.closes.length - 1]!;
  for (let i = s.closes.length - 2; i >= Math.max(0, s.closes.length - n); i--) {
    if (s.closes[i]! >= c) return false;
  }
  return true;
}

/** Lowest close of the last `n` closes, or null without enough closes. */
function lowOf(s: Series, n: number): number | null {
  if (s.closes.length < n) return null;
  let low = Infinity;
  for (let i = s.closes.length - n; i < s.closes.length; i++) {
    if (s.closes[i]! < low) low = s.closes[i]!;
  }
  return low;
}

function entrySignal(s: Series): boolean {
  const r = rsi(s);
  if (r === null) return false;
  const closes = s.closes;
  const prev = closes.length >= 2 ? closes[closes.length - 2]! : null;
  const prev2 = closes.length >= 3 ? closes[closes.length - 3]! : null;
  const now = closes[closes.length - 1]!;
  // A. Washout-breakout: fell hard over 12 bars, now printing a fresh 6-bar high
  //    with the close rising and the RSI turning up from below 45.
  const wash = ret(s, WASHOUT_BARS);
  if (
    wash !== null && wash <= WASHOUT_DROP &&
    isHigh(s, BREAKOUT_BARS) &&
    prev !== null && now > prev &&
    r < RSI_TURN_MAX && s.prevRsi !== null && r > s.prevRsi
  ) return true;
  // B. Oversold bounce: deeply oversold and two rising closes in a row.
  if (r < RSI_OVERSOLD && prev !== null && prev2 !== null && now > prev && prev > prev2) return true;
  // C. Momentum breakout: strong 24-bar gain and a fresh 24-bar high.
  const mom = ret(s, MOMENTUM_BARS);
  if (mom !== null && mom >= MOMENTUM_GAIN && isHigh(s, MOMENTUM_BARS)) return true;
  return false;
}

function exitSignal(state: BarsState, symbol: string, held: { qty: bigint; cost: bigint }, r: number | null, s: Series): boolean {
  const value = state.value(symbol, held.qty);
  if (value * 100n >= held.cost * TAKE_PROFIT) return true;
  if (value * 100n <= held.cost * STOP_LOSS) return true;
  if (r !== null && r >= RSI_OVERBOUGHT) return true;
  const low = lowOf(s, WASHOUT_BARS);
  const now = s.closes[s.closes.length - 1];
  if (low !== null && now !== undefined && now <= low) return true;
  const since = enteredAt.get(symbol);
  if (since !== undefined && state.seq - since >= MAX_HOLD_BARS && value * 100n <= held.cost * 101n) return true;
  return false;
}

await runBars({
  onBatch(state, batch) {
    for (const fill of batch.fills) {
      if (fill.status !== 'filled') continue;
      if (fill.side === 'buy') enteredAt.set(fill.symbol, fill.fill_bar);
      if (fill.side === 'sell') enteredAt.delete(fill.symbol);
    }
    const fresh = new Set<string>();
    for (const bar of batch.bars) {
      push(bar);
      fresh.add(bar.symbol);
    }
    if (state.warmingUp) return [];
    const { caps, fees } = state.hello;
    const sells: SellInput[] = [];
    const entries: string[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (!fresh.has(symbol)) continue;
      const s = series.get(symbol)!;
      const r = rsi(s);
      const held = state.positions.get(symbol);
      if (held !== undefined) {
        if (exitSignal(state, symbol, held, r, s)) {
          sells.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      } else if (entrySignal(s)) {
        entries.push(symbol);
      }
      s.prevRsi = r;
    }

    const orders: OrderInput[] = sells.slice(0, caps.max_orders_per_bar);
    if (sells.length > 0) return orders; // sells fill next bar; buy with the proceeds then
    const room = MAX_POSITIONS - state.positions.size;
    if (room <= 0 || entries.length === 0) return orders;
    const stake = state.equity / BigInt(MAX_POSITIONS);
    const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
    let cash = state.cash;
    for (const symbol of entries) {
      if (orders.length >= caps.max_orders_per_bar) break;
      if (state.positions.size + orders.filter((o) => o.side === 'buy').length >= MAX_POSITIONS) break;
      let slice = stake < byWeight ? stake : byWeight;
      if (cash < slice) slice = cash;
      if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) break;
      orders.push({ side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS } as BuyInput);
      cash -= slice;
    }
    return orders;
  },
});
