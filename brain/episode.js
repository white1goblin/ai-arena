// Run one deterministic match and return fitness + stats. Pure function of (sim, seed, params).
import { makeNet, DEFAULT_LAYERS } from './mlp.js';
import { STAGES, makeScorer } from './rewards.js';

export function runEpisode(sim, { stage, seed, red, blue = null, layers = DEFAULT_LAYERS, record = false }) {
  const cfg = STAGES[stage];
  const match = sim.createMatch({ seed, opponent: cfg.opponent, seconds: cfg.seconds });
  const consts = sim.CONSTS ?? {};
  const netR = makeNet(red, layers), netB = blue ? makeNet(blue, layers) : null;
  const sR = makeScorer(stage, 'red', consts), sB = netB ? makeScorer(stage, 'blue', consts) : null;
  const frames = record ? [] : null;
  while (!match.done) {
    const aR = Float64Array.from(netR.forward(match.observe('red')));
    const aB = netB ? Float64Array.from(netB.forward(match.observe('blue'))) : null;
    const ev = match.step({ red: aR, blue: aB });
    const iR = match.info('red'), iB = cfg.opponent === 'none' ? null : match.info('blue');
    sR.step(ev, iR, iB);
    if (sB) sB.step(ev, iB, iR);
    if (frames) frames.push(match.snapshot ? match.snapshot() : null);
  }
  return { red: sR.total, blue: sB ? sB.total : null, tallyRed: sR.tally, tallyBlue: sB?.tally ?? null, winner: match.winner ?? null, frames };
}
