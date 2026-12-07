// Rebuild a recorded match exactly: node brain/replay.js runs/main/replays/s1-gen-0010.json [sim/index.js]
// Returns per-step snapshots via match.snapshot() for render/ (Nima). Deterministic because sim + brain use seeded PRNG only.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runEpisode } from './episode.js';
export async function replay(file, simPath) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sim = await import(pathToFileURL(path.resolve(simPath)).href);
  return { meta: r, ...runEpisode(sim, { stage: r.stage, seed: r.seed, red: r.red, blue: r.blue, layers: r.layers, record: true }) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await replay(process.argv[2], process.argv[3] ?? new URL('./mock-sim.js', import.meta.url).pathname);
  console.log(JSON.stringify({ gen: res.meta.gen, red: res.red, blue: res.blue, frames: res.frames.length, winner: res.winner }));
}
