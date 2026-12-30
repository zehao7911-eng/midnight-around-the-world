import * as THREE from '../vendor/three.module.min.js';
import {
  BEAT, TRAVEL, CITIES, INTRO_BEATS, SEG_BEATS, SONG_END_BEAT, TOTAL_BEATS,
  WIN_PERFECT, WIN_GREAT, WIN_GOOD, buildChart, planetAngleAtBeat, citySegmentStart,
} from './chart.js';
import { createWorld, placeOnSurface } from './planet.js';
import { buildLandmark } from './landmarks.js';
import { Fireworks } from './fx.js';
import { MusicEngine } from './audio.js';

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const scoreEl = $('score');
const dotsEl = $('dots');
const cityChip = $('cityChip');
const cityChipName = $('cityChipName');
const judgeWrap = $('judgeWrap');
const judgeText = $('judgeText');
const comboText = $('comboText');
const noteHint = $('noteHint');
const greetEl = $('greet');
const startHint = $('startHint');
const finaleBanner = $('finaleBanner');
const resultEl = $('result');
const btnSound = $('btnSound');
const btnRestart = $('btnRestart');
const btnReplay = $('btnReplay');

CITIES.forEach((c) => {
  const d = document.createElement('span');
  d.className = 'dot';
  d.style.setProperty('--c', '#' + new THREE.Color(c.colors[0]).getHexString());
  dotsEl.appendChild(d);
});
const dots = [...dotsEl.children];

// ---------------------------------------------------------------------------
// Renderer / scene / camera
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(DPR);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);
const world = createWorld(scene);
const fx = new Fireworks(scene, camera, world.glowTex);
const music = new MusicEngine();

const landmarks = CITIES.map((c, i) => {
  const lm = buildLandmark(c);
  placeOnSurface(lm.group, world.cityDirs[i], 0);
  world.spinGroup.add(lm.group);
  return lm;
});

const camLook = new THREE.Vector3(0, 5.15, 1.6);
const camBase = new THREE.Vector3();
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = w / Math.max(1, h);
  camera.aspect = aspect;
  camera.fov = aspect < 0.62 ? 50 : 42;
  const halfW = aspect < 0.62 ? 3.3 : 4.6;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let dist = halfW / (tanH * Math.min(aspect, 1.0));
  dist = THREE.MathUtils.clamp(dist, 11, 22);
  const el = THREE.MathUtils.degToRad(12);
  camBase.set(camLook.x, camLook.y + Math.sin(el) * dist, camLook.z + Math.cos(el) * dist);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  const scale = (h * DPR) / (2 * tanH);
  fx.setScale(scale);
  world.starMat.uniforms.uScale.value = scale;
}
resize();
window.addEventListener('resize', resize);

// ---------------------------------------------------------------------------
// Sprites: rocket heads, approach rings, shockwaves, hold progress
// ---------------------------------------------------------------------------
function ringCanvasTex(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = '#ffffff';
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 14;
  ctx.lineWidth = kind === 'H' ? 18 : 12;
  ctx.beginPath();
  ctx.arc(128, 128, 100, 0, Math.PI * 2);
  ctx.stroke();
  if (kind === 'H') {
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(128, 128, 78, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (kind === 'F') {
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const y of [118, 158]) {
      ctx.beginPath();
      ctx.moveTo(92, y); ctx.lineTo(128, y - 34); ctx.lineTo(164, y);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ringTex = { T: ringCanvasTex('T'), H: ringCanvasTex('H'), F: ringCanvasTex('F') };
const TYPE_COL = { T: 0xffd257, H: 0x6ff0ff, F: 0xff6fae };

function makePool(n, map, order = 7) {
  const arr = [];
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    s.visible = false;
    s.renderOrder = order;
    scene.add(s);
    arr.push(s);
  }
  return arr;
}
const rocketPool = makePool(18, world.glowTex, 8);
const ringPool = makePool(14, ringTex.T, 9);
const shockPool = makePool(5, world.ringTex, 9);
const shocks = shockPool.map((s) => ({ s, t: 9 }));
let shockCursor = 0;
function shockwave(p, color, size = 2.6) {
  const sh = shocks[shockCursor];
  shockCursor = (shockCursor + 1) % shocks.length;
  sh.s.position.copy(p);
  sh.s.material.color.set(color);
  sh.s.visible = true;
  sh.t = 0;
  sh.size = size;
}

const holdRing = new THREE.Mesh(
  new THREE.PlaneGeometry(1.9, 1.9),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uP: { value: 0 }, uC: { value: new THREE.Color(0x6ff0ff) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vUv; uniform float uP; uniform vec3 uC;
      void main(){ vec2 p = vUv - 0.5; float r = length(p); float a = atan(p.x, p.y) / 6.28318 + 0.5;
        float band = smoothstep(0.43, 0.41, r) * smoothstep(0.33, 0.35, r);
        float on = step(a, uP); vec3 c = mix(uC*0.25, uC + 0.3, on);
        gl_FragColor = vec4(c, band * (0.35 + on*0.65)); }`,
  })
);
holdRing.visible = false;
holdRing.renderOrder = 9;
scene.add(holdRing);

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let phase = 'ready';
let notes = [];
let score = 0, combo = 0, maxCombo = 0;
let counts = { PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0 };
let cityState = [];
let activeRockets = [];
let holdNote = null;
let flickNote = null, flickY = 0, flickT0 = 0;
const pointers = new Set();
let lastCityShown = -1;
let finaleStarted = false, finaleT = 0, resultShown = false;
let starPunch = 0;
let ambientT = [];
let judgeTimer = 0, greetTimer = 0;
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const clock = new THREE.Clock();
let elapsed = 0;
const AUTO = new URLSearchParams(location.search).has('autoplay');

function reset() {
  notes = buildChart();
  score = 0; combo = 0; maxCombo = 0;
  counts = { PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0 };
  cityState = CITIES.map((_, i) => ({ total: notes.filter((n) => n.city === i).length, hit: 0, weight: 0, judged: 0, done: false, lit: false }));
  activeRockets.forEach((r) => { r.sprite.visible = false; r.ring.visible = false; });
  activeRockets = [];
  rocketPool.forEach((s) => (s.visible = false));
  ringPool.forEach((s) => (s.visible = false));
  holdNote = null; flickNote = null;
  holdRing.visible = false;
  music.stopHiss();
  lastCityShown = -1;
  finaleStarted = false; finaleT = 0; resultShown = false;
  ambientT = CITIES.map(() => 0.5 + Math.random());
  landmarks.forEach((lm) => { lm.lit = false; lm.pulse = 0; lm.dropProgress = undefined; });
  world.cityGlows.forEach((g) => (g.material.opacity = 0));
  fx.clear();
  dots.forEach((d) => (d.className = 'dot'));
  scoreEl.textContent = '0';
  cityChip.classList.remove('show');
  judgeWrap.classList.remove('show');
  greetEl.classList.remove('show');
  finaleBanner.classList.remove('show');
  resultEl.classList.remove('show');
  noteHint.classList.remove('show');
  comboText.textContent = '';
}

function startGame() {
  reset();
  music.start();
  phase = 'playing';
  startHint.classList.add('hidden');
}

function songNow() {
  return phase === 'ready' ? 0 : music.songTime();
}

// ---------------------------------------------------------------------------
// Judging
// ---------------------------------------------------------------------------
const POINTS = { PERFECT: 300, GREAT: 200, GOOD: 100 };
const WEIGHT = { PERFECT: 1, GREAT: 0.8, GOOD: 0.5 };
function downgrade(j) { return j === 'PERFECT' ? 'GREAT' : 'GOOD'; }

function showJudge(j) {
  judgeText.textContent = j;
  judgeText.className = 'judge-text j-' + j.toLowerCase();
  comboText.textContent = combo >= 3 ? `${combo} COMBO` : '';
  judgeWrap.classList.remove('show');
  void judgeWrap.offsetWidth;
  judgeWrap.classList.add('show');
  judgeTimer = 0.7;
}

function registerHit(note, judge, kind = 'tap') {
  note.state = 'hit';
  note.judge = judge;
  counts[judge]++;
  combo++;
  maxCombo = Math.max(maxCombo, combo);
  score += Math.round(POINTS[judge] * (1 + Math.min(combo, 60) * 0.02));
  scoreEl.textContent = score.toLocaleString('en-US');
  const cs = cityState[note.city];
  cs.hit++; cs.weight += WEIGHT[judge]; cs.judged++;
  const city = CITIES[note.city];
  const sc = judge === 'PERFECT' ? 1.12 : judge === 'GREAT' ? 1 : 0.85;
  const p = world.starPos;
  if (kind === 'flick') {
    fx.burst('mega', tmpV.copy(p).add(new THREE.Vector3(0, 1.4, 0)), city.colors, 1.25);
    music.whoosh();
  } else if (kind === 'hold') {
    fx.burst(city.burst === 'willow' ? 'willow' : 'chrys', tmpV.copy(p).add(new THREE.Vector3(0, 0.9, 0)), city.colors, 1.15);
  } else {
    const types = [city.burst, 'peony', city.burst, 'ring'];
    fx.burst(types[note.id % types.length], tmpV.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 1.0, -0.4)), city.colors, sc);
  }
  shockwave(p, TYPE_COL[note.type], judge === 'PERFECT' ? 3.2 : 2.6);
  starPunch = 1;
  landmarks[note.city].hit();
  music.hit(note.pitch, judge);
  if (navigator.vibrate) { try { navigator.vibrate(judge === 'PERFECT' ? 14 : 8); } catch (e) { /* ignore */ } }
  showJudge(judge);
  releaseRocket(note);
  checkCity(note.city);
}

function registerMiss(note) {
  if (note.state === 'hit' || note.state === 'missed') return;
  note.state = 'missed';
  counts.MISS++;
  combo = 0;
  cityState[note.city].judged++;
  if (note.rocket) fx.fizzle(note.rocket.pos);
  music.miss();
  showJudge('MISS');
  releaseRocket(note);
  checkCity(note.city);
}

function releaseRocket(note) {
  if (!note.rocket) return;
  note.rocket.sprite.visible = false;
  note.rocket.ring.visible = false;
  activeRockets = activeRockets.filter((r) => r !== note.rocket);
  note.rocket = null;
}

function checkCity(ci) {
  const cs = cityState[ci];
  if (cs.done || cs.judged < cs.total) return;
  cs.done = true;
  const ratio = cs.weight / cs.total;
  const city = CITIES[ci];
  if (ratio >= 0.55) {
    cs.lit = true;
    landmarks[ci].lit = true;
    landmarks[ci].dropProgress = undefined;
    music.unlock(ci);
    music.cityLit();
    dots[ci].className = 'dot lit';
    greetEl.textContent = city.greet;
    greetEl.style.setProperty('--c', '#' + new THREE.Color(city.colors[0]).getHexString());
    greetEl.classList.remove('show');
    void greetEl.offsetWidth;
    greetEl.classList.add('show');
    greetTimer = 1.9;
    const lm = landmarks[ci];
    lm.anchor.getWorldPosition(tmpV2);
    for (let k = 0; k < 3; k++) {
      setTimeout(() => {
        if (phase === 'ready') return;
        lm.anchor.getWorldPosition(tmpV2);
        fx.burst(['peony', 'ring', 'chrys'][k], tmpV2.clone().add(new THREE.Vector3((k - 1) * 1.1, 1.6 + k * 0.5, 0)), city.colors, 0.8);
      }, k * 160);
    }
  } else {
    dots[ci].className = 'dot dim';
    music.cityDim();
    greetEl.textContent = `${city.name} slept through midnight…`;
    greetEl.style.setProperty('--c', '#9aa0c8');
    greetEl.classList.remove('show');
    void greetEl.offsetWidth;
    greetEl.classList.add('show');
    greetTimer = 1.6;
  }
}

function findCandidate(t) {
  let best = null;
  for (const n of notes) {
    if (n.state !== 'pending') continue;
    if (n.time - t > WIN_GOOD) break;
    if (Math.abs(t - n.time) <= WIN_GOOD) { best = n; break; }
  }
  return best;
}

function judgeFor(err) {
  const a = Math.abs(err);
  return a <= WIN_PERFECT ? 'PERFECT' : a <= WIN_GREAT ? 'GREAT' : 'GOOD';
}

function onDown(e) {
  if (e.target.closest && e.target.closest('button')) return;
  music.ensure();
  if (phase === 'ready') { startGame(); return; }
  if (phase !== 'playing') return;
  pointers.add(e.pointerId);
  const t = songNow();
  const n = findCandidate(t);
  if (!n) return;
  const j = judgeFor(t - n.time);
  if (n.type === 'T') {
    registerHit(n, j);
  } else if (n.type === 'H') {
    n.state = 'holding';
    n.judge = j;
    holdNote = n;
    releaseRocket(n);
    music.startHiss();
    music.hit(n.pitch, j);
    fx.burst('glitter', world.starPos, CITIES[n.city].colors, 1);
    landmarks[n.city].hit();
    starPunch = 1;
    showJudge(j);
  } else if (n.type === 'F') {
    n.state = 'flicking';
    n.judge = j;
    flickNote = n;
    flickY = e.clientY;
    flickT0 = performance.now();
  }
}

function onMove(e) {
  if (flickNote && flickY - e.clientY > 24) {
    const n = flickNote;
    flickNote = null;
    registerHit(n, n.judge, 'flick');
  }
}

function onUp(e) {
  pointers.delete(e.pointerId);
  if (flickNote) {
    const n = flickNote;
    flickNote = null;
    registerHit(n, downgrade(n.judge), 'flick');
  }
  if (holdNote && pointers.size === 0) finishHold(songNow(), true);
}

function finishHold(t, released) {
  const n = holdNote;
  if (!n) return;
  holdNote = null;
  music.stopHiss();
  holdRing.visible = false;
  const full = !released || t >= n.endTime - 0.22;
  const j = full ? n.judge : 'GOOD';
  if (CITIES[n.city].id === 'newyork') landmarks[n.city].dropProgress = full ? 1 : undefined;
  registerHit(n, j, 'hold');
}

canvas.addEventListener('pointerdown', onDown);
window.addEventListener('pointermove', onMove);
window.addEventListener('pointerup', onUp);
window.addEventListener('pointercancel', onUp);
window.addEventListener('keydown', (e) => {
  if (e.repeat || !(e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyJ' || e.code === 'KeyF')) return;
  e.preventDefault();
  onDown({ target: canvas, pointerId: 'k', clientY: 0 });
});
window.addEventListener('keyup', (e) => {
  if (!(e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyJ' || e.code === 'KeyF')) return;
  if (flickNote) { const n = flickNote; flickNote = null; registerHit(n, n.judge, 'flick'); }
  onUp({ pointerId: 'k' });
});

btnSound.addEventListener('click', () => {
  music.ensure();
  btnSound.classList.toggle('muted', music.toggleMute());
});
btnRestart.addEventListener('click', () => { music.ensure(); music.stop(); startGame(); });
btnReplay.addEventListener('click', () => { music.ensure(); music.stop(); startGame(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) music.suspend(); else music.resume();
});

// ---------------------------------------------------------------------------
// Rockets
// ---------------------------------------------------------------------------
function launchRocket(n) {
  n.launched = true;
  const sprite = rocketPool.find((s) => !s.visible);
  const ring = ringPool.find((s) => !s.visible);
  if (!sprite || !ring) return;
  const lm = landmarks[n.city];
  const start = new THREE.Vector3();
  lm.anchor.getWorldPosition(start);
  const end = world.starPos.clone();
  const side = ((n.id % 3) - 1) * 0.9;
  const ctrl = start.clone().lerp(end, 0.5).add(new THREE.Vector3(side, 1.1, 0.25));
  sprite.material.color.setHex(TYPE_COL[n.type]);
  sprite.visible = true;
  const s = n.type === 'T' ? 0.62 : 0.85;
  sprite.scale.set(s, s, 1);
  ring.material.map = ringTex[n.type];
  ring.material.color.setHex(TYPE_COL[n.type]);
  ring.material.needsUpdate = true;
  ring.position.copy(end);
  ring.visible = true;
  const r = { note: n, sprite, ring, start, ctrl, end, pos: start.clone(), color: CITIES[n.city].colors[0] };
  n.rocket = r;
  activeRockets.push(r);
}

function bezier(out, a, b, c, u) {
  const iu = 1 - u;
  out.set(
    iu * iu * a.x + 2 * iu * u * b.x + u * u * c.x,
    iu * iu * a.y + 2 * iu * u * b.y + u * u * c.y,
    iu * iu * a.z + 2 * iu * u * b.z + u * u * c.z
  );
  return out;
}

function updateRockets(t) {
  for (const r of activeRockets) {
    const n = r.note;
    const u = (t - (n.time - TRAVEL)) / TRAVEL;
    if (u <= 1) bezier(r.pos, r.start, r.ctrl, r.end, Math.max(0, u));
    else {
      // overshoot: continue upward and fade
      r.pos.copy(r.end).add(tmpV.set(0, (u - 1) * 2.5, 0));
    }
    r.sprite.position.copy(r.pos);
    const fade = u > 1 ? Math.max(0, 1 - (u - 1) * 6) : 1;
    r.sprite.material.opacity = fade;
    if (u > 0 && u < 1.05) fx.trail(r.pos, n.type === 'T' ? 0xffc86b : TYPE_COL[n.type], n.type === 'T' ? 0.12 : 0.16);
    // approach ring shrinks to the star exactly on the beat
    const k = Math.max(0, 1 - u);
    const rs = 1.05 + k * 2.4;
    r.ring.scale.set(rs, rs, 1);
    r.ring.material.opacity = Math.min(1, u * 2.2) * (u > 1 ? Math.max(0, 1 - (u - 1) * 8) : 1) * 0.95;
  }
}

// ---------------------------------------------------------------------------
// Finale: "2027" written in fireworks by every city you lit
// ---------------------------------------------------------------------------
let textPoints = [];
function buildTextPoints() {
  const c = document.createElement('canvas');
  c.width = 420; c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '140px "Lilita One", "Arial Black", sans-serif';
  ctx.fillText('2027', 210, 86);
  const d = ctx.getImageData(0, 0, 420, 160).data;
  const pts = [];
  for (let y = 0; y < 160; y += 5) for (let x = 0; x < 420; x += 5) {
    if (d[(y * 420 + x) * 4 + 3] > 140) pts.push([(x - 210) / 420, (80 - y) / 420]);
  }
  for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
  textPoints = pts.slice(0, 520);
}
document.fonts && document.fonts.load('140px "Lilita One"').then(buildTextPoints, buildTextPoints);
buildTextPoints();

function startFinale() {
  finaleStarted = true;
  finaleT = 0;
  phase = 'finale';
  cityChip.classList.remove('show');
  noteHint.classList.remove('show');
  const litIdx = cityState.map((c, i) => (c.lit ? i : -1)).filter((i) => i >= 0);
  const sources = litIdx.length ? litIdx : [-1];
  const center = new THREE.Vector3(0, 9.7, 1.4);
  const W = Math.min(6.0, 5.2 * Math.max(1, camera.aspect * 1.6));
  const palette = [0xffd257, 0xffffff, 0xff8fd1, 0x6ff0ff, 0xffb347];
  textPoints.forEach(([x, y], k) => {
    const src = sources[k % sources.length];
    const from = new THREE.Vector3();
    if (src >= 0) landmarks[src].anchor.getWorldPosition(from);
    else from.copy(world.beamBase);
    const to = new THREE.Vector3(center.x + x * W, center.y + y * W, center.z);
    const col = src >= 0 ? CITIES[src].colors[k % 2] : palette[k % palette.length];
    fx.homing(from, to, k % 5 === 0 ? 0xffffff : col, 0.15, 1.35 + Math.random() * 0.35, 2.9 - Math.random() * 0.3);
  });
  for (let k = 0; k < 7; k++) {
    setTimeout(() => {
      if (phase !== 'finale' && phase !== 'result') return;
      const p = new THREE.Vector3((Math.random() - 0.5) * 6, 6.5 + Math.random() * 4.5, -1 - Math.random() * 2);
      const city = CITIES[(sources[k % sources.length] + 10) % 10] || CITIES[k % 10];
      fx.burst(['chrys', 'peony', 'ring', 'palm', 'willow', 'heart', 'mega'][k], p, city.colors, 1.05);
      music.finaleBoom();
    }, 1500 + k * 420);
  }
  setTimeout(() => {
    if (phase !== 'finale') return;
    finaleBanner.classList.add('show');
  }, 1500);
}

function showResult() {
  resultShown = true;
  phase = 'result';
  finaleBanner.classList.remove('show');
  const total = notes.length;
  const acc = (counts.PERFECT * 1 + counts.GREAT * 0.8 + counts.GOOD * 0.5) / total;
  const lit = cityState.filter((c) => c.lit).length;
  const stars = acc >= 0.9 && lit === 10 ? 3 : acc >= 0.7 ? 2 : acc >= 0.4 ? 1 : 0;
  const titles = ['THE WORLD OVERSLEPT', 'NEW YEAR NEWBIE', 'GLOBAL PARTY STARTER', 'MIDNIGHT MAESTRO'];
  $('resTitle').textContent = lit >= 1 ? 'HAPPY 2027, WORLD!' : 'MIDNIGHT MISSED!';
  $('resRank').textContent = titles[stars];
  $('resScore').textContent = score.toLocaleString('en-US');
  $('resCities').textContent = `${lit}/10`;
  $('resAcc').textContent = `${Math.round(acc * 100)}%`;
  $('resCombo').textContent = String(maxCombo);
  [...document.querySelectorAll('.rstar')].forEach((s, i) => s.classList.toggle('on', i < stars));
  resultEl.classList.add('show');
}

// ---------------------------------------------------------------------------
// HUD helpers
// ---------------------------------------------------------------------------
function projectToScreen(v, out) {
  tmpV.copy(v).project(camera);
  out.x = (tmpV.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-tmpV.y * 0.5 + 0.5) * window.innerHeight;
  return out;
}
const starScreen = { x: 0, y: 0 };

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;
  music.tick();
  const t = songNow();
  const beat = t / BEAT;

  // planet spin locked to the song
  const spinBeat = phase === 'ready' ? Math.sin(elapsed * 0.6) * 0.35 : beat;
  world.spinGroup.rotation.y = -planetAngleAtBeat(spinBeat);
  world.cloudGroup.rotation.y = -planetAngleAtBeat(spinBeat) * 0.55 - elapsed * 0.015;

  if (phase === 'playing') {
    for (const n of notes) {
      if (!n.launched && t >= n.time - TRAVEL) launchRocket(n);
      if (n.time - TRAVEL > t) break;
    }
    if (AUTO) {
      for (const n of notes) {
        if (n.time > t) break;
        if (n.state !== 'pending') continue;
        if (n.type === 'T') registerHit(n, 'PERFECT');
        else if (n.type === 'F') registerHit(n, 'PERFECT', 'flick');
        else {
          n.state = 'holding'; n.judge = 'PERFECT'; holdNote = n;
          releaseRocket(n); music.startHiss(); music.hit(n.pitch, 'PERFECT');
          landmarks[n.city].hit(); showJudge('PERFECT');
        }
      }
    }
    for (const n of notes) {
      if (n.state === 'pending' && t > n.time + WIN_GOOD) registerMiss(n);
      if (n.time > t) break;
    }
    if (flickNote && performance.now() - flickT0 > 320) { const n = flickNote; flickNote = null; registerHit(n, downgrade(n.judge), 'flick'); }
    if (holdNote) {
      const p = Math.min(1, (t - holdNote.time) / Math.max(0.01, holdNote.endTime - holdNote.time));
      holdRing.visible = true;
      holdRing.position.copy(world.starPos);
      holdRing.quaternion.copy(camera.quaternion);
      holdRing.material.uniforms.uP.value = p;
      fx.fountain(world.starPos, CITIES[holdNote.city].colors[k3()], 3, 2.6, 0.9);
      if (CITIES[holdNote.city].id === 'newyork') landmarks[holdNote.city].dropProgress = p;
      if (t >= holdNote.endTime) finishHold(t, false);
    }
    // current city chip
    const ci = Math.floor((beat - INTRO_BEATS + 1.5) / SEG_BEATS);
    if (ci >= 0 && ci < CITIES.length && ci !== lastCityShown) {
      lastCityShown = ci;
      const c = CITIES[ci];
      cityChipName.textContent = c.name;
      cityChip.style.setProperty('--c', '#' + new THREE.Color(c.colors[0]).getHexString());
      cityChip.classList.remove('show');
      void cityChip.offsetWidth;
      cityChip.classList.add('show');
      dots.forEach((d, i) => d.classList.toggle('cur', i === ci));
    }
    // HOLD / SWIPE hint
    const upcoming = notes.find((n) => n.state === 'pending' && n.time - t < TRAVEL && n.time - t > -WIN_GOOD);
    if (upcoming && upcoming.type !== 'T') {
      noteHint.textContent = upcoming.type === 'H' ? 'HOLD' : 'SWIPE UP';
      noteHint.className = 'note-hint show ' + (upcoming.type === 'H' ? 'h' : 'f');
    } else if (holdNote) {
      noteHint.textContent = 'KEEP HOLDING';
      noteHint.className = 'note-hint show h';
    } else {
      noteHint.classList.remove('show');
    }
    if (beat >= SONG_END_BEAT + 0.5 && !finaleStarted) startFinale();
  }
  if (phase === 'finale') {
    finaleT += dt;
    if (finaleT > 6.4 && !resultShown) showResult();
  }
  updateRockets(t);

  // ambient celebrations from lit cities
  if (phase !== 'ready') {
    cityState.forEach((cs, i) => {
      if (!cs.lit) return;
      ambientT[i] -= dt;
      if (ambientT[i] > 0) return;
      ambientT[i] = 1.1 + Math.random() * 1.6;
      landmarks[i].anchor.getWorldPosition(tmpV2);
      if (tmpV2.z < 0.2 || tmpV2.y < 0.5) return;
      const city = CITIES[i];
      fx.burst(Math.random() < 0.5 ? 'peony' : 'ring', tmpV2.clone().add(new THREE.Vector3(0, 1.1 + Math.random() * 0.8, 0)), city.colors, 0.42);
      if (city.id === 'paris') fx.burst('glitter', tmpV2.clone().add(new THREE.Vector3(0, -0.6, 0)), city.colors, 1);
      if (city.id === 'honolulu') fx.fountain(tmpV2, 0xff8a3c, 10, 2.4, 0.5);
    });
  }

  // landmarks & glows
  landmarks.forEach((lm, i) => {
    lm.update(dt, elapsed);
    const g = world.cityGlows[i].material;
    g.opacity += ((lm.lit ? 0.9 : 0) - g.opacity) * Math.min(1, dt * 3);
  });

  // beam / star pulse
  const frac = ((beat % 1) + 1) % 1;
  const bp = phase === 'playing' ? Math.exp(-frac * 6) : 0.2 + Math.sin(elapsed * 3) * 0.1;
  world.beamMat.uniforms.uTime.value = elapsed;
  world.beamMat.uniforms.uBoost.value = bp * 0.6 + starPunch * 0.8;
  world.starMat.uniforms.uTime.value = elapsed;
  starPunch = Math.max(0, starPunch - dt * 4);
  const ss = 1 + bp * 0.12 + starPunch * 0.35;
  world.starHolder.scale.setScalar(ss);
  world.starMesh.rotation.y = elapsed * 0.9;
  world.starMesh.rotation.z = Math.sin(elapsed * 1.3) * 0.12;
  world.starGlow.material.opacity = 0.7 + bp * 0.3;
  world.spotRing.material.opacity = 0.45 + bp * 0.5;

  for (const sh of shocks) {
    if (sh.t > 0.45) { sh.s.visible = false; continue; }
    sh.t += dt;
    const u = sh.t / 0.45;
    const s = sh.size * (0.5 + u * 0.9);
    sh.s.scale.set(s, s, 1);
    sh.s.material.opacity = (1 - u) * 0.9;
  }

  fx.update(dt, elapsed);

  // camera: gentle float, slight lift during finale
  const lift = phase === 'finale' || phase === 'result' ? Math.min(1, finaleT / 1.6) : 0;
  camera.position.set(camBase.x + Math.sin(elapsed * 0.35) * 0.12, camBase.y + Math.sin(elapsed * 0.5) * 0.08 + lift * 1.2, camBase.z);
  tmpV2.copy(camLook).add(new THREE.Vector3(0, lift * 2.3, 0));
  camera.lookAt(tmpV2);

  // HUD follow star
  projectToScreen(world.starPos, starScreen);
  judgeWrap.style.transform = `translate(${starScreen.x}px, ${starScreen.y - 96}px)`;
  noteHint.style.transform = `translate(${starScreen.x}px, ${starScreen.y + 52}px)`;

  renderer.render(scene, camera);
}

let kc = 0;
function k3() { kc = (kc + 1) % 3; return kc; }

reset();
frame();
