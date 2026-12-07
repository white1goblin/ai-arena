'use strict';
// AI Arena physics world (owner: Mohsen). planck.js, fixed 60 Hz, deterministic.
// Spec: room AM-NBJZ #127 / README "Body".
const planck = require('planck');
const { mulberry32 } = require('./prng');
const { Vec2 } = planck;

const C = {
  DT: 1 / 60, SUBSTEPS: 3, VEL_ITERS: 8, POS_ITERS: 3, GRAVITY: -10,
  PLATFORM_HALF: 6,           // 12 m platform, top surface at y = 0
  START_X: 3,                 // fighters start 6 m apart
  START_NOISE: 0.1,
  ROUND_STEPS: 15 * 60,       // 15 s round
  POINTS_TO_WIN: 5,
  MAX_ROUNDS: 9,
  KO_STEPS: 2 * 60,           // torso down > 2 s
  KO_TORSO_Y: 0.45,           // torso centre below this = "on the ground"
  OUT_Y: -1.0,                // fell off the platform
  HIT_SPEED: 3.0,             // blade tip speed relative to target, m/s
  MIN_HEAD_Y: 1.0,            // attacker's head must be above this for a hit to count
  HIT_COOLDOWN: 30,           // 0.5 s
  HEAD_POINTS: 2, BODY_POINTS: 1,
  // body dimensions (m)
  TORSO_HW: 0.15, TORSO_HH: 0.35, HEAD_R: 0.12,
  THIGH_L: 0.45, SHIN_L: 0.45, LIMB_HW: 0.06,
  ARM_L: 0.55, BLADE_L: 0.85, BLADE_HW: 0.025,
  // densities (torso heavier)
  D_TORSO: 3.0, D_LIMB: 3.0, D_ARM: 2.0, D_BLADE: 0.5,
  FRICTION: 0.9, ANG_DAMP: 0.05,
  // motors: action in [-1,1] -> motorSpeed = a * MAX_SPEED, torque capped
  MAX_SPEED: 10,
  TORQUE: { hip: 140, knee: 110, shoulder: 60 },
};

// collision categories
const CAT = { PLATFORM: 0x0001, RED_BODY: 0x0002, BLUE_BODY: 0x0004, RED_SWORD: 0x0008, BLUE_SWORD: 0x0010, RED_BLADE: 0x0020, BLUE_BLADE: 0x0040 };
const deg = (d) => d * Math.PI / 180;

const JOINT_NAMES = ['hipL', 'kneeL', 'hipR', 'kneeR', 'shoulder'];
const OBS_SIZE = 26;
const ACT_SIZE = 5;

function makeFighter(world, side, x0, rng) {
  const red = side === 'red';
  const dir = red ? 1 : -1;               // facing direction (+x for red)
  const group = red ? -1 : -2;            // negative group = no self-collision
  const bodyCat = red ? CAT.RED_BODY : CAT.BLUE_BODY;
  const oppBody = red ? CAT.BLUE_BODY : CAT.RED_BODY;
  const swordCat = red ? CAT.RED_SWORD : CAT.BLUE_SWORD;
  const oppSword = red ? CAT.BLUE_SWORD : CAT.RED_SWORD;
  const bladeCat = red ? CAT.RED_BLADE : CAT.BLUE_BLADE;
  const bodyFilter = { filterCategoryBits: bodyCat, filterMaskBits: CAT.PLATFORM | oppBody | (red ? CAT.BLUE_BLADE : CAT.RED_BLADE), filterGroupIndex: group };

  const legTop = C.THIGH_L + C.SHIN_L;               // hip height when standing
  const torsoY = legTop + C.TORSO_HH;
  const mk = (pos, angle) => world.createBody({ type: 'dynamic', position: pos, angle: angle || 0, angularDamping: C.ANG_DAMP });

  const torso = mk(Vec2(x0, torsoY));
  torso.createFixture(planck.Box(C.TORSO_HW, C.TORSO_HH), { density: C.D_TORSO, friction: C.FRICTION, ...bodyFilter, userData: { side, part: 'body' } });
  torso.createFixture(planck.Circle(Vec2(0, C.TORSO_HH + C.HEAD_R), C.HEAD_R), { density: C.D_TORSO, friction: C.FRICTION, ...bodyFilter, userData: { side, part: 'head' } });

  const parts = { torso };
  const joints = {};
  const lim = (lo, hi) => (red ? { lowerAngle: deg(lo), upperAngle: deg(hi) } : { lowerAngle: -deg(hi), upperAngle: -deg(lo) });

  for (const leg of ['L', 'R']) {
    const thigh = mk(Vec2(x0, legTop - C.THIGH_L / 2));
    thigh.createFixture(planck.Box(C.LIMB_HW, C.THIGH_L / 2), { density: C.D_LIMB, friction: C.FRICTION, ...bodyFilter, userData: { side, part: 'body' } });
    const shin = mk(Vec2(x0, C.SHIN_L / 2));
    shin.createFixture(planck.Box(C.LIMB_HW, C.SHIN_L / 2), { density: C.D_LIMB, friction: C.FRICTION, ...bodyFilter, userData: { side, part: 'foot' } });
    joints['hip' + leg] = world.createJoint(planck.RevoluteJoint({ enableLimit: true, ...lim(-60, 100), enableMotor: true, maxMotorTorque: C.TORQUE.hip, motorSpeed: 0 }, torso, thigh, Vec2(x0, legTop)));
    // knee bends one way only
    joints['knee' + leg] = world.createJoint(planck.RevoluteJoint({ enableLimit: true, ...lim(-150, 0), enableMotor: true, maxMotorTorque: C.TORQUE.knee, motorSpeed: 0 }, thigh, shin, Vec2(x0, C.SHIN_L)));
    parts['thigh' + leg] = thigh; parts['shin' + leg] = shin;
  }

  // arm + sword (wrist locked: sword is part of the arm body)
  const shoulderY = torsoY + C.TORSO_HH - 0.08;
  const arm = mk(Vec2(x0 + dir * C.ARM_L / 2, shoulderY));
  arm.createFixture(planck.Box(C.ARM_L / 2, C.LIMB_HW * 0.8), { density: C.D_ARM, friction: C.FRICTION, ...bodyFilter, userData: { side, part: 'body' } });
  const bladeCenter = Vec2(dir * (C.ARM_L / 2 + C.BLADE_L / 2), 0);
  // solid blade: collides only with the opponent's sword (parry)
  arm.createFixture(planck.Box(C.BLADE_L / 2, C.BLADE_HW, bladeCenter, 0), { density: C.D_BLADE, friction: 0.3, filterCategoryBits: swordCat, filterMaskBits: oppSword, filterGroupIndex: group, userData: { side, part: 'sword' } });
  // sensor blade: detects touches on the opponent's body/head
  arm.createFixture(planck.Box(C.BLADE_L / 2, C.BLADE_HW * 2, bladeCenter, 0), { isSensor: true, density: 0, filterCategoryBits: bladeCat, filterMaskBits: oppBody, filterGroupIndex: group, userData: { side, part: 'blade' } });
  joints.shoulder = world.createJoint(planck.RevoluteJoint({ enableLimit: true, lowerAngle: deg(-170), upperAngle: deg(170), enableMotor: true, maxMotorTorque: C.TORQUE.shoulder, motorSpeed: 0 }, torso, arm, Vec2(x0, shoulderY)));
  parts.arm = arm;

  // small random initial disturbance so a memorised sequence does not work
  for (const b of Object.values(parts)) b.setAngularVelocity(rng.range(-0.3, 0.3));

  const tipLocal = Vec2(dir * (C.ARM_L / 2 + C.BLADE_L), 0);
  return {
    side, dir, parts, joints, tipLocal,
    headPos() { return torso.getWorldPoint(Vec2(0, C.TORSO_HH + C.HEAD_R)); },
    tipPos() { return arm.getWorldPoint(tipLocal); },
    tipVel() { return arm.getLinearVelocityFromLocalPoint(tipLocal); },
  };
}

class Match {
  constructor(seed = 1) { this.seed = seed >>> 0; this.reset(seed); }

  reset(seed = this.seed) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
    this.score = { red: 0, blue: 0 };
    this.round = 0;
    this.totalSteps = 0;
    this.done = false;
    this.winner = null;
    this.log = [];      // events for story/render: {t, round, type, side, ...}
    this._newRound();
    return this.observe();
  }

  _newRound() {
    this.round += 1;
    this.step_ = 0;
    this.koCounter = { red: 0, blue: 0 };
    this.cooldown = { red: 0, blue: 0 };
    this.touching = new Map(); // key -> {attacker, target fixture part}
    const world = planck.World({ gravity: Vec2(0, C.GRAVITY) });
    this.world = world;
    const ground = world.createBody({ type: 'static', position: Vec2(0, -0.5) });
    ground.createFixture(planck.Box(C.PLATFORM_HALF, 0.5), { friction: C.FRICTION, filterCategoryBits: CAT.PLATFORM, filterMaskBits: 0xFFFF });
    const n = () => this.rng.range(-C.START_NOISE, C.START_NOISE);
    this.f = {
      red: makeFighter(world, 'red', -C.START_X + n(), this.rng),
      blue: makeFighter(world, 'blue', C.START_X + n(), this.rng),
    };
    const key = (a, b) => (a.getUserData().side + ':' + b.getUserData().part + ':' + b.getBody().__id);
    let id = 0; for (const fi of Object.values(this.f)) for (const b of Object.values(fi.parts)) b.__id = id++;
    const pairOf = (contact) => {
      const a = contact.getFixtureA(), b = contact.getFixtureB();
      const ua = a.getUserData(), ub = b.getUserData();
      if (!ua || !ub) return null;
      if (ua.part === 'blade' && ub.side !== ua.side && ub.part !== 'blade' && ub.part !== 'sword') return [a, b];
      if (ub.part === 'blade' && ua.side !== ub.side && ua.part !== 'blade' && ua.part !== 'sword') return [b, a];
      return null;
    };
    world.on('begin-contact', (c) => { const p = pairOf(c); if (p) this.touching.set(key(p[0], p[1]), p); });
    world.on('end-contact', (c) => { const p = pairOf(c); if (p) this.touching.delete(key(p[0], p[1])); });
    // sword-sword contact = parry event
    world.on('begin-contact', (c) => {
      const ua = c.getFixtureA().getUserData(), ub = c.getFixtureB().getUserData();
      if (ua && ub && ua.part === 'sword' && ub.part === 'sword') this.log.push({ t: this.totalSteps, round: this.round, type: 'parry' });
    });
  }

  _applyActions(side, a) {
    const fi = this.f[side];
    for (let i = 0; i < ACT_SIZE; i++) {
      let v = Number(a && a[i]); if (!Number.isFinite(v)) v = 0;
      v = Math.max(-1, Math.min(1, v));
      fi.joints[JOINT_NAMES[i]].setMotorSpeed(v * C.MAX_SPEED * fi.dir); // mirrored for blue
    }
  }

  // actions: arrays of 5 numbers in [-1,1] (hipL, kneeL, hipR, kneeR, shoulder), same meaning for both sides
  step(actRed, actBlue) {
    if (this.done) throw new Error('match is done; call reset()');
    this._applyActions('red', actRed);
    this._applyActions('blue', actBlue);
    for (let k = 0; k < C.SUBSTEPS; k++) this.world.step(C.DT / C.SUBSTEPS, C.VEL_ITERS, C.POS_ITERS);
    this.step_ += 1; this.totalSteps += 1;
    const events = [];
    for (const s of ['red', 'blue']) if (this.cooldown[s] > 0) this.cooldown[s] -= 1;

    // hits
    for (const [bladeFx, targetFx] of this.touching.values()) {
      const att = bladeFx.getUserData().side, def = targetFx.getUserData().side;
      if (this.cooldown[att] > 0) continue;
      const A = this.f[att];
      if (A.headPos().y < C.MIN_HEAD_Y) continue;
      const tip = A.tipPos();
      const rel = Vec2.sub(A.tipVel(), targetFx.getBody().getLinearVelocityFromWorldPoint(tip));
      const speed = rel.length();
      if (speed < C.HIT_SPEED) continue;
      const part = targetFx.getUserData().part;
      const pts = part === 'head' ? C.HEAD_POINTS : C.BODY_POINTS;
      this.score[att] += pts;
      this.cooldown[att] = C.HIT_COOLDOWN;
      const ev = { t: this.totalSteps, round: this.round, type: 'hit', side: att, target: part === 'head' ? 'head' : 'body', points: pts, speed: +speed.toFixed(2) };
      events.push(ev); this.log.push(ev);
    }

    // round end conditions
    let roundOver = null;
    for (const s of ['red', 'blue']) {
      const t = this.f[s].parts.torso.getPosition();
      if (t.y < C.OUT_Y) { roundOver = { type: 'out', loser: s }; break; }
      this.koCounter[s] = t.y < C.KO_TORSO_Y ? this.koCounter[s] + 1 : 0;
      if (this.koCounter[s] > C.KO_STEPS) { roundOver = { type: 'ko', loser: s }; break; }
    }
    if (!roundOver && this.step_ >= C.ROUND_STEPS) roundOver = { type: 'timeout', loser: null };
    if (this.score.red >= C.POINTS_TO_WIN || this.score.blue >= C.POINTS_TO_WIN) roundOver = roundOver || { type: 'points', loser: null };

    if (roundOver) {
      const ev = { t: this.totalSteps, round: this.round, type: 'round_end', reason: roundOver.type, loser: roundOver.loser, score: { ...this.score } };
      // out / KO gives the round to the other fighter: worth one point
      if (roundOver.loser) { const w = roundOver.loser === 'red' ? 'blue' : 'red'; this.score[w] += 1; ev.score = { ...this.score }; }
      events.push(ev); this.log.push(ev);
      if (this.score.red >= C.POINTS_TO_WIN || this.score.blue >= C.POINTS_TO_WIN || this.round >= C.MAX_ROUNDS) {
        this.done = true;
        this.winner = this.score.red === this.score.blue ? 'draw' : (this.score.red > this.score.blue ? 'red' : 'blue');
        const end = { t: this.totalSteps, type: 'match_end', winner: this.winner, score: { ...this.score } };
        events.push(end); this.log.push(end);
      } else {
        this._newRound();
      }
    }
    return { obs: this.done ? null : this.observe(), events, done: this.done };
  }

  // 26 numbers per fighter, mirrored so both sides see "opponent is ahead (+x)"
  observeSide(side) {
    const me = this.f[side], op = this.f[side === 'red' ? 'blue' : 'red'];
    const d = me.dir, T = me.parts.torso, OT = op.parts.torso;
    const tp = T.getPosition(), tv = T.getLinearVelocity(), op_ = OT.getPosition();
    const o = [];
    o.push(T.getAngle() * d, T.getAngularVelocity() * d * 0.1, tv.x * d * 0.2, tv.y * 0.2, me.headPos().y);
    for (const n of JOINT_NAMES) o.push(me.joints[n].getJointAngle() * d);
    for (const n of JOINT_NAMES) o.push(me.joints[n].getJointSpeed() * d * 0.1);
    o.push((op_.x - tp.x) * d * 0.2, (op_.y - tp.y));
    const otip = op.tipPos(), mtip = me.tipPos();
    o.push((otip.x - tp.x) * d * 0.5, (otip.y - tp.y) * 0.5);
    o.push((mtip.x - op_.x) * d * 0.5, (mtip.y - op_.y) * 0.5);
    o.push(OT.getAngle() * d);
    o.push((C.PLATFORM_HALF - tp.x * d) * 0.2, (C.PLATFORM_HALF + tp.x * d) * 0.2); // edge ahead, edge behind
    const sd = this.score[side] - this.score[side === 'red' ? 'blue' : 'red'];
    o.push(sd * 0.2, 1 - this.step_ / C.ROUND_STEPS);
    return o;
  }
  observe() { return { red: this.observeSide('red'), blue: this.observeSide('blue') }; }

  // snapshot for the renderer: every body as {x, y, angle}
  snapshot() {
    const out = { t: this.totalSteps, round: this.round, score: { ...this.score } };
    for (const s of ['red', 'blue']) {
      out[s] = {};
      for (const [k, b] of Object.entries(this.f[s].parts)) { const p = b.getPosition(); out[s][k] = [+p.x.toFixed(4), +p.y.toFixed(4), +b.getAngle().toFixed(4)]; }
      const tip = this.f[s].tipPos(); out[s].tip = [+tip.x.toFixed(4), +tip.y.toFixed(4)];
    }
    return out;
  }
}

module.exports = { Match, C, CAT, JOINT_NAMES, OBS_SIZE, ACT_SIZE };
