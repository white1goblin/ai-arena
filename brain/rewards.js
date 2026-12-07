// Per-step reward shaping for each curriculum stage (King, room #126).
// `ev` = events returned by match.step(); `me`/`op` = match.info(side) for the scored fighter / opponent.
// Weight of the stay-upright bonus in stages 2-3 (env UPRIGHT_W, default 1). Raised for the 'fight standing' fine-tune (Nima #239).
export const UPRIGHT_W = Number(process.env.UPRIGHT_W || 1);
export const STAGES = {
  1: { name: 'stand', opponent: 'none', seconds: 10 },
  2: { name: 'dummy', opponent: 'dummy', seconds: 15 },
  3: { name: 'fight', opponent: 'agent', seconds: 15 },
};

export function makeScorer(stage, side, consts) {
  const other = side === 'red' ? 'blue' : 'red';
  const stand = consts.HEAD_STAND_Y ?? 1.7;
  const minHead = consts.MIN_HEAD_Y ?? 1.0;
  const dt = consts.DT ?? 1 / 60;
  let total = 0, fell = false, prevDist = null;
  const tally = { hits: 0, taken: 0, headSum: 0, steps: 0, falls: 0, offEdge: 0, parries: 0 };
  return {
    tally,
    step(ev, me, op) {
      tally.steps++; tally.headSum += me.headY;
      const upright = me.headY >= minHead;
      // Uprightness u in [0,1], steep (^4): crouching on one knee (head ~1.0 m) earns ~0.11, full stand (1.73 m) earns 1.
      // Fix for the 'kneeling loophole' Nima spotted in the gen-100 champion (room #196).
      const u = Math.min(me.headY / stand, 1) ** 4;
      if (stage === 1) {
        total += u * dt;
        if (me.torsoOnGround && !fell) { total -= 5; fell = true; tally.falls++; }
      } else {
        for (const h of ev.hits ?? []) {
          const pts = h.target === 'head' ? 2 : 1;
          if (h.by === side) { total += 10 * pts; tally.hits++; }
          else { if (stage === 3) total -= 10 * pts; tally.taken++; }
        }
        if (ev.parry) tally.parries++;
        if (stage === 2 && op) {
          const d = Math.abs(op.x - me.x);
          if (prevDist !== null && upright) total += 0.5 * (prevDist - d);
          prevDist = d;
        }
        total += UPRIGHT_W * u * dt; // up to +15*UPRIGHT_W per 15 s round for staying fully upright
        total -= 1e-3 * (me.energy ?? 0);
        if (me.torsoOnGround && !fell) { total -= 5; fell = true; tally.falls++; }
        if (ev.offEdge === side) { total -= 20; tally.offEdge++; }
        if (ev.ko === other || ev.offEdge === other) total += 20;
      }
      return total;
    },
    get total() { return total; },
  };
}
