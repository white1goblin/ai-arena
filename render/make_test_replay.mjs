// Fake replay (kinematic, no physics) to test the renderer before sim/ exists.
import fs from 'fs';
const fps = 60, secs = 6, frames = [];
const L = { torso: 0.7, thigh: 0.48, shin: 0.48, arm: 0.6, sword: 1.0 };
function seg(part, x0, y0, ang, len, r) { // segment starting at (x0,y0) pointing at ang
  return { part, x: x0 + Math.cos(ang) * len / 2, y: y0 + Math.sin(ang) * len / 2, a: ang, len, r, end: [x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len] };
}
function fighter(x, dir, t, phase) {
  const hipY = 0.96 + 0.03 * Math.sin(t * 6 + phase);
  const parts = [];
  const torso = seg('torso', x, hipY, Math.PI / 2 + dir * 0.15, L.torso, 0.14);
  const lunge = Math.max(0, Math.sin(t * 2.2 + phase));
  for (const s of [-1, 1]) {
    const th = seg('thigh', x, hipY, -Math.PI / 2 + s * 0.35 + dir * 0.2 * lunge * s, L.thigh, 0.09);
    const sh = seg('shin', th.end[0], th.end[1], -Math.PI / 2 + s * 0.1, L.shin, 0.075);
    parts.push(th, sh);
  }
  parts.push(torso);
  parts.push({ part: 'head', x: torso.end[0] + dir * 0.02, y: torso.end[1] + 0.17, a: 0, r: 0.15 });
  const sh = [torso.end[0] - dir * 0.03, torso.end[1] - 0.06];
  const armA = (dir > 0 ? 0 : Math.PI) + dir * (0.9 * Math.sin(t * 3.1 + phase) - 0.2);
  const arm = seg('arm', sh[0], sh[1], armA, L.arm, 0.07);
  const sw = seg('sword', arm.end[0], arm.end[1], armA + dir * 0.25, L.sword, 0.03);
  parts.push(arm, sw);
  return parts.map(({ end, ...p }) => p);
}
let score = [0, 0];
for (let i = 0; i < fps * secs; i++) {
  const t = i / fps;
  const gap = 1.6 - 0.5 * Math.max(0, Math.sin(t * 2.2));
  const events = [];
  if (i === 150) { score[0]++; events.push({ type: 'hit', by: 0, zone: 'head', x: 0.3, y: 1.9 }); }
  if (i === 290) { score[1]++; events.push({ type: 'hit', by: 1, zone: 'body', x: -0.2, y: 1.3 }); }
  frames.push({ t, gen: 500, score: [...score], bodies: [fighter(-gap, 1, t, 0), fighter(gap, -1, t, 1.3)], events });
}
fs.writeFileSync(process.argv[2] || 'test_replay.json', JSON.stringify({ fps, arena: { width: 12 }, fighters: [{ name: 'RED', color: '#ff3b3b' }, { name: 'BLUE', color: '#2f7bff' }], frames }));
console.log('ok');
