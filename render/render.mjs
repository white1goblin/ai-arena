// AI Arena HITSTOP renderer (Nima). Usage:
//   node render.mjs replay.json out.mp4 [--vertical] [--caption "LINE ONE|KEYWORD"]
// Replay format (see FORMAT.md): units are meters, y up, angle in radians.
import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
import { spawn } from 'child_process';

const args = process.argv.slice(2);
const [inPath, outPath] = args;
const vertical = args.includes('--vertical');
const capIdx = args.indexOf('--caption');
const caption = capIdx >= 0 ? args[capIdx + 1] : null;
const R = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;
const FPS = R.fps || 60;
const OUT_FPS = 30;
const step = Math.max(1, Math.round(FPS / OUT_FPS));
const arenaW = (R.arena && R.arena.width) || 12;
const scale = (vertical ? W * 0.92 : W * 0.78) / arenaW; // px per meter
const groundPx = vertical ? H * 0.66 : H * 0.80;
const toPx = (x, y) => [W / 2 + x * scale, groundPx - y * scale];

const canvas = createCanvas(W, H);
const g = canvas.getContext('2d');
const ff = spawn('ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(OUT_FPS), '-i', '-',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '18', outPath], { stdio: ['pipe', 'inherit', 'inherit'] });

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
  g.fillStyle = '#3a3550'; g.fillRect(lx, groundPx, rx - lx, 18 * (scale / 100) + 14);
  g.fillStyle = '#8f86b8'; g.fillRect(lx, groundPx, rx - lx, 4);
  g.fillStyle = '#1a1626'; g.fillRect(lx + 20, groundPx + 18, rx - lx - 40, H - groundPx);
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
  const y0 = vertical ? H * 0.16 : H * 0.15;
  g.font = `900 ${big}px sans-serif`;
  g.lineWidth = 14; g.strokeStyle = '#000'; g.strokeText(l1, W / 2, y0); g.fillStyle = '#fff'; g.fillText(l1, W / 2, y0);
  if (l2) { g.strokeText(l2, W / 2, y0 + big * 1.1); g.fillStyle = '#ffd23f'; g.fillText(l2, W / 2, y0 + big * 1.1); }
  g.restore();
}

function hud(f) {
  g.save(); g.font = `800 ${vertical ? 44 : 38}px sans-serif`; g.textAlign = 'left';
  const y = vertical ? H * 0.06 : 60;
  if (f.gen != null) { g.fillStyle = '#ffd23f'; g.fillText(`GEN ${f.gen}`, 40, y); }
  if (f.score) {
    g.textAlign = 'right';
    g.fillStyle = R.fighters[0].color; g.fillText(`${R.fighters[0].name} ${f.score[0]}`, W - 260, y);
    g.fillStyle = R.fighters[1].color; g.fillText(`${f.score[1]} ${R.fighters[1].name}`, W - 40, y);
  }
  g.restore();
}

function drawFrame(f, mono, zoom) {
  g.save();
  if (zoom) { g.translate(zoom.x, zoom.y); g.scale(zoom.s, zoom.s); g.translate(-zoom.x, -zoom.y); }
  background(mono);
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

async function push() {
  const buf = canvas.data ? canvas.data() : g.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(buf.buffer || buf))) await new Promise(r => ff.stdin.once('drain', r));
}

const HIT_FREEZE = 8, IMPACT = 3; // output frames
let capAlpha = caption ? 1 : 0;
for (let i = 0; i < R.frames.length; i += step) {
  const f = R.frames[i];
  // collect hits in this output step
  const hits = [];
  for (let k = i; k < Math.min(i + step, R.frames.length); k++) for (const e of (R.frames[k].events || [])) if (e.type === 'hit') hits.push(e);
  drawFrame(f, false); hud(f); captionDraw(caption, capAlpha); await push();
  for (const h of hits) {
    const [hx, hy] = toPx(h.x, h.y);
    for (let k = 0; k < IMPACT; k++) { drawFrame(f, true); speedLines(hx, hy); await push(); }
    for (let k = 0; k < HIT_FREEZE; k++) {
      drawFrame(f, false, { x: hx, y: hy, s: 1.0 + 0.06 * (k + 1) });
      hud(f);
      captionDraw(`${h.zone === 'head' ? 'HEAD' : 'CLEAN'}|HIT!`, 1); await push();
    }
  }
}
ff.stdin.end();
await new Promise(r => ff.on('close', r));
console.log('wrote', outPath);
