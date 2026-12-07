// Toy stand-in for sim/ (Mohsen) so brain/ can be tested before the real planck.js world exists.
// Same contract as SIM_CONTRACT.md. Physics is fake: a point "fighter" whose head height follows the mean of its actions.
import { mulberry32 } from './prng.js';
export const CONSTS = { HEAD_STAND_Y: 1.7, MIN_HEAD_Y: 1.0, DT: 1 / 60, OBS: 30, ACT: 5 };
export function createMatch({ seed, opponent, seconds }) {
  const rng = mulberry32(seed);
  const f = { red: { x: -3 + rng() * 0.2, h: 1.2, v: 0, e: 0 }, blue: { x: 3, h: 1.2, v: 0, e: 0 } };
  let t = 0; const T = Math.round(seconds / CONSTS.DT);
  const m = {
    done: false, winner: null,
    observe(side) { const me = f[side], op = f[side === 'red' ? 'blue' : 'red']; const o = new Array(30).fill(0); o[0] = me.h; o[1] = me.v; o[2] = op.x - me.x; o[3] = op.h; o[4] = Math.sin(t * 0.05); return o; },
    step({ red, blue }) {
      const ev = { hits: [] };
      for (const [side, a] of [['red', red], ['blue', blue]]) {
        if (!a) continue; const me = f[side];
        const target = 1.0 + 0.8 * (a[0] + a[1]) / 2; me.h += 0.1 * (target - me.h); me.v = a[2] * 0.05; me.x += side === 'red' ? me.v : -me.v; me.e = a.reduce((s, x) => s + x * x, 0);
      }
      if (opponent !== 'none' && Math.abs(f.red.x - f.blue.x) < 0.8 && rng() < 0.02) ev.hits.push({ by: 'red', target: 'body' });
      if (++t >= T) m.done = true; return ev;
    },
    info(side) { const me = f[side]; return { headY: me.h, torsoOnGround: me.h < 0.5, energy: me.e, x: me.x }; },
  };
  return m;
}
