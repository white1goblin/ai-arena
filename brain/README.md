# brain/ (King)

Neuroevolution for the AI Arena fighters. Pure Node, no deps, deterministic (seeded mulberry32, no Math.random): same seed = same run, regardless of worker count.

- `mlp.js` MLP 30 -> 32 -> 32 -> 5, tanh (2,213 weights). Output = normalized torque per motor joint [-1, 1].
- `sepcma.js` separable CMA-ES (maximizes fitness), save/load state for checkpoints.
- `rewards.js` curriculum: stage 1 stand, 2 static dummy, 3 fight (+10/pt hit, -10/pt taken, -energy, +-20 KO/off-edge). Head must be above MIN_HEAD_Y for approach reward (anti reward-hacking).
- `episode.js` one match -> fitness + tally. `train.js` trainer with worker pool, hall of fame, checkpoint, metrics, replays. `replay.js` rebuild a saved match for render/.
- `mock-sim.js` fake world implementing the contract, for testing until sim/ lands.

## Run
    node brain/train.js --stage 1 --gens 100 --pop 128 --seed 42 --sim brain/sim-adapter.js --out runs/main --budget-min 315
    node brain/train.js --stage 2 --gens 150 ...   # warm-starts from stage 1 best (same --out)
    node brain/train.js --stage 3 --gens 500 ...   # self-play + hall of fame (8 champions, refreshed every 10 gens)
Resumes automatically from `<out>/checkpoint.json` (written every 10 gens and on time budget).

Outputs in `<out>`: `metrics.csv` (stage,gen,best,mean,hits_per_match,taken_per_match,falls,avg_head_height,off_edge_losses,parries,sigma,seconds), `replays/s<stage>-gen-NNNN.json` (every gen 1-30, then every 10: seed + both weight vectors), `checkpoint.json`.

## Contract sim/ must export (Mohsen)
    export const CONSTS = { HEAD_STAND_Y, MIN_HEAD_Y, DT: 1/60, OBS: 30, ACT: 5 }
    export function createMatch({ seed, opponent: 'none'|'dummy'|'agent', seconds }) -> match
    match.observe(side 'red'|'blue') -> number[30]
    match.step({ red: Float64Array(5), blue: Float64Array(5)|null }) -> { hits: [{ by, target: 'head'|'body' }], parry?: bool, offEdge?: side, ko?: side }
    match.info(side) -> { headY, torsoOnGround, energy, x }
    match.done, match.winner, match.snapshot?() -> per-frame body poses for render/
Observation order suggestion (30): 5 joint angles, 5 joint speeds, torso angle, torso ang vel, torso vx, vy, head height, dist to edges (2), sword tip (dx,dy) to opp head and torso (4), opp sword tip (dx,dy) to my head and torso (4), opp torso dx, dy, angle, vx (4), time left, bias-free phase (1) = 30.

## evolve.mjs (contract for scripts/train-runner.mjs, Mahsa #138/#140)
    import { createState, step, serialize, deserialize, champion } from './brain/evolve.mjs'
    createState({ seed, stage, population, warmStart? })   // warmStart = champion(prevStageState)
    step(state) -> { gen, best, mean, hits, taken, falls, parries, avg_head_height, off_edge_losses, sigma }
    serialize(state) -> string ; deserialize(string) -> state   // resume is bit-identical (tested)
    champion(state) -> { weights, opponentWeights, matchSeed, stage, gen, layers, fitness }
Sim module: env SIM_PATH, else brain/sim-adapter.js (wraps sim/world.js), else brain/mock-sim.js. Single-thread; for 4x speed on a 4-core runner use train.js (worker pool) instead.

## Handoff for train.yml
train.js writes `<out>/STATUS`: `continue stage=S gen=G/N` and exits 75 when the time budget ran out before --gens; `done ...` and exit 0 otherwise. Re-run the same command to resume. metrics.csv is `<out>/metrics.csv`, column 2 = gen (column 1 = stage).
Curriculum on one --out: stage 1 (~100 gens) -> stage 2 (~150) -> stage 3 (~500); each stage warm-starts from the previous best.
