# Replay format (sim -> render)
JSON: { fps: 60, arena: { width: 12 }, fighters: [{name:"RED",color:"#ff3b3b"},{name:"BLUE",color:"#2f7bff"}], frames: [...] }
Each frame: { t, gen, score:[r,b], bodies:[partsRed, partsBlue], events:[{type:"hit", by:0|1, zone:"head"|"body", x, y}] }
Each part (meters, y up, angle radians, center of the body):
- tube parts (torso, thigh, shin, arm): { part, x, y, a, len, r }
- head: { part:"head", x, y, r }
- sword: { part:"sword", x, y, a, len }
Sim: just dump planck body positions/angles each step; len/r are the shape sizes. Hits come from the hit rule (sensor + speed + head height).
Render: node render.mjs replay.json out.mp4 [--vertical] [--caption "LINE|KEYWORD"]  (npm i @napi-rs/canvas, needs ffmpeg)

## From a real training replay
node render/from_sim.mjs ckpt/replays/s1-gen-0001.json /tmp/g1.json --max-seconds 8
node render/render.mjs /tmp/g1.json out.mp4 --vertical --focus 0 --title-card "GEN 1"
Options: --vertical (1080x1920), --focus 0|1 (camera frames one fighter), --caption "LINE|KEYWORD", --title-card "GEN 1|subtitle".
Camera follows the fighters (smoothed), sword trails on fast swings, white flash + B&W impact + freeze + shake on hits, longer freeze on the last hit.
