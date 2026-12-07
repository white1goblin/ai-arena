// Bridges Mohsen's sim/world.js (CommonJS Match) to the brain contract (README "Contract").
// One episode = ONE round (ends at round_end or `seconds`), so a generation stays cheap:
// stage 1: 600 steps, stage 2/3: 900 steps. Blue is passive (zero actions) for opponent 'none'/'dummy'.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Match, C, OBS_SIZE, ACT_SIZE } = require('../sim/world.js');

export const CONSTS = { HEAD_STAND_Y: 1.73, MIN_HEAD_Y: C.MIN_HEAD_Y, DT: C.DT, OBS: OBS_SIZE, ACT: ACT_SIZE };
const ZERO = new Array(ACT_SIZE).fill(0);

export function createMatch({ seed, opponent, seconds }) {
  const m = new Match(seed >>> 0);
  const maxSteps = Math.round(seconds / C.DT);
  let obs = m.observe(), steps = 0, logLen = 0;
  const act = { red: ZERO, blue: ZERO };
  const energy = (a) => { let e = 0; for (let i = 0; i < a.length; i++) e += a[i] * a[i]; return e; };
  const wrap = {
    done: false, winner: null,
    observe(side) { return obs[side]; },
    step({ red, blue }) {
      act.red = red ?? ZERO; act.blue = opponent === 'agent' && blue ? blue : ZERO;
      const r = m.step(act.red, act.blue);
      steps++;
      const ev = { hits: [] };
      for (const e of r.events) {
        if (e.type === 'hit') ev.hits.push({ by: e.side, target: e.target });
        if (e.type === 'round_end') {
          if (e.reason === 'out') ev.offEdge = e.loser;
          if (e.reason === 'ko') ev.ko = e.loser;
          wrap.done = true;
          wrap.winner = e.loser ? (e.loser === 'red' ? 'blue' : 'red') : (m.score.red === m.score.blue ? 'draw' : m.score.red > m.score.blue ? 'red' : 'blue');
        }
      }
      for (; logLen < m.log.length; logLen++) if (m.log[logLen].type === 'parry') ev.parry = true;
      if (r.done || steps >= maxSteps) wrap.done = true;
      if (!wrap.done) obs = r.obs ?? m.observe();
      return ev;
    },
    info(side) {
      const f = m.f[side];
      return { headY: f.headPos().y, torsoOnGround: f.parts.torso.getPosition().y < C.KO_TORSO_Y, energy: energy(act[side]), x: f.parts.torso.getPosition().x };
    },
    snapshot() { return m.snapshot(); },
    get log() { return m.log; },
  };
  return wrap;
}
