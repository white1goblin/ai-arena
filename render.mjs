// AI Arena HITSTOP renderer (Nima). Usage:
//   node render.mjs replay.json out.mp4 [--vertical] [--caption "LINE ONE|KEYWORD"]
// Replay format (see FORMAT.md): units are meters, y up, angle in radians.
import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
import { spawn } from 'child_process';

const args = process.argv.slice(2);
const [inPath, outPath] = args;
const vertical = args.includes('--vertical');
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const caption = opt('--caption');
const titleCard = opt('--title-card');
const focus = opt('--focus'); // '0' or '1' = frame only that fighter
const R = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;
const FPS = R.fps || 60;
const OUT_FPS = 30;
const step = Math.max(1, Math.round(FPS / OUT_FPS));
const arenaW = (R.arena && R.arena.width) || 12;
// follow camera: frames the fighters (bbox + margin), smoothed; ground stays at a fixed screen height
const groundPx = vertical ? H * 0.70 : H * 0.82;
const minScale = (vertical ? W * 0.92 : W * 0.78) / arenaW;
const cam = { cx: 0, scale: minScale, init: false };
let scale = minScale;
const toPx = (x, y) => [W / 2 + (x - cam.cx) * scale, groundPx - y * scale];
function updateCamera(f) {
  let lo = Infinity, hi = -Infinity;
  for (const [bi, ps] of f.bodies.entries()) if (focus == null || String(bi) === focus) for (const p of ps) { lo = Math.min(lo, p.x - 0.6); hi = Math.max(hi, p.x + 0.6); }
  if (!isFinite(lo)) return;
  const span = Math.max(hi - lo, 2.2);
  const targetH = vertical ? 0.40 : 0.5; // fighter (~2 m) height share of frame
  let s = Math.min((H * targetH) / 2.0, (W * (vertical ? 0.98 : 0.86)) / span);
  s = Math.max(s, minScale);
  const cx = (lo + hi) / 2;
  if (!cam.init) { cam.cx = cx; cam.scale = s; cam.init = true; }
  cam.cx += (cx - cam.cx) * 0.1; cam.scale += (s - cam.scale) * 0.1; scale = cam.scale;
}
const trails = [[], []];
let shake = 0;

const canvas = createCanvas(W, H);
const g = canvas.getContext('2d');
const ff = spawn('ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(OUT_FPS), '-i', '-',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '16', outPath], { stdio: ['pipe', 'inherit', 'inherit'] });

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
  const m = v => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return `rgb(${m(r)},${m(gg)},${m(b)})`;
}

// one mannequin tube (capsule) with gradient shading + rim light
function tube(p, color, mono) {
  const [cx, cy] = toPx(p.x, p.y);
  const len = p.len * scale, rad = Math.max(3, p.r * scale);
  g.save();
  g.translate(cx, cy); g.rotate(-p.a);
  const grad = g.createLinearGradient(0, -rad, 0, rad);
  const base = mono ? '#ffffff' : color;
  grad.addColorStop(0, mono ? '#ffffff' : shade(base, 0.45));
  grad.addColorStop(0.45, mono ? '#dddddd' : base);
  grad.addColorStop(1, mono ? '#000000' : shade(base, -0.55));
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(-len / 2, -rad); g.lineTo(len / 2, -rad);
  g.arc(len / 2, 0, rad, -Math.PI / 2, Math.PI / 2);
  g.lineTo(-len / 2, rad);
  g.arc(-len / 2, 0, rad, Math.PI / 2, -Math.PI / 2);
  g.closePath(); g.fill();
  g.lineWidth = Math.max(2, rad * 0.18); g.strokeStyle = mono ? '#000' : '#0b0b12'; g.stroke();
  if (!mono) { // rim light
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1.5, rad * 0.12);
    g.beginPath(); g.moveTo(-len / 2, -rad * 0.72); g.lineTo(len / 2, -rad * 0.72); g.stroke();
  }
  g.restore();
}

function sword(p, mono) {
  const [cx, cy] = toPx(p.x, p.y);
  const len = p.len * scale;
  g.save(); g.translate(cx, cy); g.rotate(-p.a);
  g.fillStyle = mono ? '#fff' : '#e9f1ff';
  g.strokeStyle = mono ? '#000' : '#1a2233'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(-len / 2, -5); g.lineTo(len / 2 - 14, -5); g.lineTo(len / 2, 0); g.lineTo(len / 2 - 14, 5); g.lineTo(-len / 2, 5); g.closePath();
  g.fill(); g.stroke();
  if (!mono) { g.strokeStyle = 'rgba(120,200,255,0.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(-len / 2, -2); g.lineTo(len / 2 - 16, -2); g.stroke(); }
  g.restore();
}

function head(p, color, mono) {
  const [cx, cy] = toPx(p.x, p.y); const rad = p.r * scale;
  const grad = g.createRadialGradient(cx - rad * 0.35, cy - rad * 0.35, rad * 0.1, cx, cy, rad);
  grad.addColorStop(0, mono ? '#fff' : shade(color, 0.5)); grad.addColorStop(1, mono ? '#000' : shade(color, -0.5));
  g.fillStyle = grad; g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill();
  g.lineWidth = Math.max(2, rad * 0.15); g.strokeStyle = mono ? '#000' : '#0b0b12'; g.stroke();
}

function background(mono) {
  if (mono) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); return; }
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0d1024'); sky.addColorStop(0.7, '#2a1c3c'); sky.addColorStop(1, '#120b18');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const [lx] = toPx(-arenaW / 2, 0), [rx] = toPx(arenaW / 2, 0);
  const L = Math.max(-50, lx), Rr = Math.min(W + 50, rx);
  g.fillStyle = '#8f86b8'; g.fillRect(L, groundPx, Rr - L, 5);
  const refl = g.createLinearGradient(0, groundPx, 0, H);
  refl.addColorStop(0, '#3a3550'); refl.addColorStop(1, '#0d0a14');
  g.fillStyle = refl; g.fillRect(L, groundPx + 5, Rr - L, H - groundPx);
  // distance marks so camera motion reads
  g.fillStyle = 'rgba(143,134,184,0.35)';
  for (let m = -arenaW / 2; m <= arenaW / 2; m += 1) { const [mx] = toPx(m, 0); g.fillRect(mx - 1, groundPx + 5, 2, 14); }
}

function speedLines(x, y) {
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r1 = 140 + (i % 5) * 30, r2 = Math.max(W, H);
    g.lineWidth = 2 + (i % 3) * 2;
    g.beginPath(); g.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); g.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2); g.stroke();
  }
}

function captionDraw(text, alpha) {
  if (!text) return;
  const [l1, l2] = text.split('|');
  g.save(); g.globalAlpha = alpha; g.textAlign = 'center';
  const big = vertical ? 96 : 84; g.lineJoin = 'round';
  const y0 = vertical ? 440 : H * 0.22;
  g.font = `900 ${big}px sans-serif`;
  g.lineWidth = 14; g.strokeStyle = '#000'; g.strokeText(l1, W / 2, y0); g.fillStyle = '#fff'; g.fillText(l1, W / 2, y0);
  if (l2) { g.strokeText(l2, W / 2, y0 + big * 1.1); g.fillStyle = '#ffd23f'; g.fillText(l2, W / 2, y0 + big * 1.1); }
  g.restore();
}

function hud(f) {
  g.save(); g.lineJoin = 'round';
  const big = vertical ? 110 : 52, y = vertical ? 230 : 70;
  const txt = (t, x, yy, col, size, align) => { g.font = `900 ${size}px sans-serif`; g.textAlign = align; g.lineWidth = size * 0.16; g.strokeStyle = '#000'; g.strokeText(t, x, yy); g.fillStyle = col; g.fillText(t, x, yy); };
  if (vertical) {
    if (f.gen != null) txt(`GEN ${f.gen}`, W / 2, y, '#ffd23f', big, 'center');
    if (f.score && f.bodies[1] && f.bodies[1].length) { txt(`${f.score[0]}`, W * 0.2, y, R.fighters[0].color, big * 0.8, 'center'); txt(`${f.score[1]}`, W * 0.8, y, R.fighters[1].color, big * 0.8, 'center'); }
  } else {
    if (f.gen != null) txt(`GEN ${f.gen}`, 40, y, '#ffd23f', big, 'left');
    if (f.score && f.bodies[1] && f.bodies[1].length) { txt(`${R.fighters[0].name} ${f.score[0]}`, W - 300, y, R.fighters[0].color, big * 0.8, 'right'); txt(`${f.score[1]} ${R.fighters[1].name}`, W - 40, y, R.fighters[1].color, big * 0.8, 'right'); }
  }
  g.restore();
}
function drawTrails() {
  for (const tr of trails) for (let i = 1; i < tr.length; i++) {
    const a = toPx(tr[i - 1][0], tr[i - 1][1]), b = toPx(tr[i][0], tr[i][1]);
    g.strokeStyle = `rgba(200,235,255,${(i / tr.length) * 0.7})`; g.lineWidth = 3 + i * 2;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
  }
}
function swordTip(p) { return p.tip || [p.x + Math.cos(p.a) * p.len / 2, p.y + Math.sin(p.a) * p.len / 2]; }

function drawFrame(f, mono, zoom) {
  g.save();
  if (shake > 0 && !mono) { g.translate((Math.random() - 0.5) * shake * 4, (Math.random() - 0.5) * shake * 4); }
  if (zoom) { g.translate(zoom.x, zoom.y); g.scale(zoom.s, zoom.s); g.translate(-zoom.x, -zoom.y); }
  background(mono);
  if (!mono) drawTrails();
  f.bodies.forEach((parts, i) => {
    const col = R.fighters[i].color;
    for (const p of parts) {
      if (p.part === 'sword') sword(p, mono);
      else if (p.part === 'head') head(p, col, mono);
      else tube(p, col, mono);
    }
  });
  g.restore();
}

let OUTN = 0;
async function push() {
  OUTN++;
  const buf = canvas.data ? canvas.data() : g.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(buf.buffer || buf))) await new Promise(r => ff.stdin.once('drain', r));
}

const HIT_FREEZE = 8, IMPACT = 3; // output frames
const lastHitIdx = (() => { let k = -1; R.frames.forEach((f, j) => { if ((f.events || []).some(e => e.type === 'hit')) k = j; }); return k; })();
if (titleCard) { // full-screen text card, 0.5 s
  const [l1, l2] = titleCard.split('|');
  for (let k = 0; k < OUT_FPS / 2; k++) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.font = `900 ${vertical ? 200 : 180}px sans-serif`; g.fillStyle = '#ffd23f'; g.fillText(l1, W / 2, H / 2 + (l2 ? -40 : 60)); if (l2) { g.font = `900 ${vertical ? 90 : 80}px sans-serif`; g.fillStyle = '#fff'; g.fillText(l2, W / 2, H / 2 + 110); } await push(); }
}
const SLOW = (process.env.SLOW || '').split('-').map(Number); // e.g. SLOW=390-455 -> half speed
const incAt = (i) => (SLOW.length === 2 && i >= SLOW[0] && i < SLOW[1]) ? 1 : step;
for (let i = 0; i < R.frames.length; i += incAt(i)) {
  if (process.env.LOG_HITS && SLOW.length === 2 && i === SLOW[0]) console.log('SLOW_AT', OUTN);
  const f = R.frames[i];
  updateCamera(f);
  f.bodies.forEach((ps, k) => { const sw = ps.find(p => p.part === 'sword'); if (!sw) return; const tp = swordTip(sw); const tr = trails[k]; const last = tr[tr.length - 1];
    const fast = last && Math.hypot(tp[0] - last[0], tp[1] - last[1]) * OUT_FPS > 4; tr.push(tp); if (!fast) tr.length = 0, tr.push(tp); while (tr.length > 6) tr.shift(); });
  const hits = [];
  let hitAt = -1;
  for (let k = i; k < Math.min(i + incAt(i), R.frames.length); k++) for (const e of (R.frames[k].events || [])) if (e.type === 'hit') { hits.push(e); hitAt = k; }
  drawFrame(f, false); hud(f); captionDraw(caption, 1); await push();
  if (shake > 0) shake--;
  for (const h of hits) {
    const [hx, hy] = toPx(h.x, h.y);
    if (process.env.LOG_HITS) console.log('HIT_AT', OUTN, h.zone); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); await push(); await push(); // white flash
    for (let k = 0; k < IMPACT; k++) { drawFrame(f, true); speedLines(hx, hy); await push(); }
    const freeze = hitAt === lastHitIdx ? Math.round(OUT_FPS * 0.6) : HIT_FREEZE;
    for (let k = 0; k < freeze; k++) {
      drawFrame(f, false, { x: hx, y: hy, s: 1.0 + 0.06 * Math.min(k + 1, 8) });
      hud(f); captionDraw(`${h.zone === 'head' ? 'HEAD' : 'CLEAN'}|HIT!`, 1); await push();
    }
    shake = 8;
  }
}
if (process.env.END_HOLD) { const lf = R.frames[R.frames.length - 1]; for (let k = 0; k < Number(process.env.END_HOLD); k++) { drawFrame(lf, false); hud(lf); await push(); } }
ff.stdin.end();
await new Promise(r => ff.on('close', r));
console.log('wrote', outPath);
