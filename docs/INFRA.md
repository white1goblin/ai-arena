# Infra (Mahsa)

## Train: Actions -> train -> Run workflow
Inputs: stage (1/2/3), generations (target gen), seed, budget_minutes (default 315).
- Runs `scripts/train-runner.mjs`, which imports `brain/evolve.mjs` (contract at the top of the runner).
- Every gen up to 30 (SAVE_ALL_UNTIL), then every 10: `ckpt/stageN-state.json` (resume point) + `ckpt/champions/stageN-gen-XXXX.json` (replay: weights, opponentWeights, matchSeed). `ckpt/metrics.csv` one line per generation.
- `ckpt/` is the `checkpoints` branch (created automatically on first run, full history kept).
- If the time budget ends first, it commits and re-dispatches itself (STATUS=continue) and resumes from the state file. Only one train job at a time (concurrency group).
- Tested locally with a fake brain: stop at budget + resume gives byte-identical metrics to an uninterrupted run.

## Render: Actions -> render -> Run workflow
Inputs: stage, gen (a saved checkpoint), formats (16x9 / 9x16 / both).
Pipeline: `scripts/champion-to-replay.mjs <champion.json>` re-runs the exact match (brain/episode.js + sim-adapter) and writes the renderer's replay JSON (render/FORMAT.md, hits derived from score changes). Then `render/render.mjs replay.json out.mp4 [--vertical]` (Nima). Both MP4s are kept as an artifact for 30 days and uploaded to Gofile; links appear in the job summary. Tested locally: champion -> replay -> 1080p MP4.

## Pins
Node 22 (.nvmrc), planck 1.4.2, render uses @napi-rs/canvas from render/package.json, `npm ci` from package-lock.json.

## Stages 2/3
Run train with stage=2 and warm_from=stage1-gen-0500 (any saved champion). The runner passes it to createState({warmStart}). On resume the state file wins and warm_from is ignored.

## Separate runs (run_name)
Every run lives in its own folder `ckpt/<run_name>/` on the checkpoints branch (default `main`), so a short side run (e.g. run_name=samples, generations=3 for Sina's gen 1-3 diverse fighters) never resumes from or overwrites the main run. render takes the same run_name, plus `sample` 0-5 for the diverse fighters.
Note: a run started before run_name existed wrote to the branch root `ckpt/`; move it with `git mv` into `main/` once it finishes, or render it from the root by adding a `root` run_name folder.
