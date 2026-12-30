import * as THREE from '../vendor/three.module.min.js';

// Toy-diorama landmarks. Local frame: +Y = up (surface normal), +Z = faces camera at midnight.

function std(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.0, ...o });
}
function gloss(color, o = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.25, ...o });
}
function mesh(geo, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  return m;
}
function box(w, h, d, mat, x, y, z) { return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z); }
function cyl(rt, rb, h, seg, mat, x, y, z) { return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y + h / 2, z); }

const texCache = new Map();
function windowTextures(facade, glass = '#26305a', cols = 4, rows = 8) {
  const key = `${facade}-${glass}-${cols}-${rows}`;
  if (texCache.has(key)) return texCache.get(key);
  const W = 64, H = 128;
  const make = (bg, win) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const cw = W / cols, rh = H / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      ctx.fillStyle = typeof win === 'function' ? win(i, j) : win;
      ctx.fillRect(i * cw + cw * 0.22, j * rh + rh * 0.24, cw * 0.56, rh * 0.52);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    return t;
  };
  const map = make(facade, glass);
  const emissiveMap = make('#000000', (i, j) => (((i * 7 + j * 13) % 5) === 0 ? '#5a4a30' : '#ffffff'));
  const res = { map, emissiveMap };
  texCache.set(key, res);
  return res;
}
function windowMat(facade, glass, cols, rows, warm = 0xffc768) {
  const t = windowTextures(facade, glass, cols, rows);
  return new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissiveMap, emissive: warm, emissiveIntensity: 0.25, roughness: 0.5 });
}

function makeBase(ground, accent) {
  const g = new THREE.Group();
  const top = std(new THREE.Color(ground).offsetHSL(0, -0.05, 0.08).getHex(), { roughness: 0.75 });
  const side = std(0x3b3f6e, { roughness: 0.6 });
  const disc = mesh(new THREE.CylinderGeometry(0.86, 0.9, 0.24, 40), [side, top, side], 0, 0.0, 0);
  disc.castShadow = false;
  const trim = mesh(new THREE.TorusGeometry(0.865, 0.022, 6, 48), std(accent, { metalness: 0.5, roughness: 0.3, emissive: accent, emissiveIntensity: 0.15 }), 0, 0.12, 0, false);
  trim.rotation.x = Math.PI / 2;
  g.add(disc, trim);
  return { group: g, trim };
}

function palm(scale = 1) {
  const g = new THREE.Group();
  const bark = std(0x9a6b42, { roughness: 0.8 });
  let y = 0, x = 0;
  for (let i = 0; i < 4; i++) {
    const seg = mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.11, 6), bark, x, y + 0.055, 0);
    seg.rotation.z = -0.12;
    g.add(seg);
    y += 0.105; x += 0.012;
  }
  const leaf = std(0x2fae5c, { flatShading: true, roughness: 0.7 });
  for (let k = 0; k < 6; k++) {
    const f = mesh(new THREE.ConeGeometry(0.045, 0.3, 4), leaf, x, y, 0);
    f.geometry.translate(0, 0.15, 0);
    f.rotation.set(0, (k / 6) * Math.PI * 2, 1.9);
    f.rotation.order = 'YXZ';
    f.scale.set(1, 1, 0.35);
    g.add(f);
  }
  g.scale.setScalar(scale);
  return g;
}

function tower(w, h, d, mat, x, z, capColor) {
  const g = new THREE.Group();
  g.add(box(w, h, d, mat, x, 0.12, z));
  if (capColor !== undefined) g.add(box(w * 1.06, 0.03, d * 1.06, std(capColor), x, 0.12 + h, z));
  return g;
}

function house(color, roof, x, z, s = 1, yaw = 0) {
  const g = new THREE.Group();
  const wm = windowMat('#' + new THREE.Color(color).getHexString(), '#3a3a62', 2, 2);
  g.add(box(0.16, 0.13, 0.14, wm, 0, 0, 0));
  const roofGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.18, 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
  const r = mesh(roofGeo, std(roof, { flatShading: true }), 0, 0.175, 0);
  r.scale.set(1, 0.9, 0.85);
  g.add(r);
  g.position.set(x, 0.12, z);
  g.rotation.y = yaw;
  g.scale.setScalar(s);
  g.userData.windowMat = wm;
  return g;
}

// ---------------------------------------------------------------------------
export function buildLandmark(city) {
  const root = new THREE.Group();
  const accent = city.colors[0];
  const base = makeBase(city.ground, accent);
  root.add(base.group);
  const lightMats = [];
  const anchor = new THREE.Object3D();
  const api = { group: root, anchor, lightMats, trim: base.trim, extra: {} };
  const addLit = (m) => { lightMats.push(m); return m; };

  const id = city.id;
  if (id === 'auckland') {
    const concrete = std(0xeeeae2, { roughness: 0.45 });
    root.add(cyl(0.07, 0.12, 1.25, 14, concrete, 0, 0.12, 0));
    root.add(cyl(0.27, 0.19, 0.15, 20, concrete, 0, 1.12, 0));
    const band = addLit(new THREE.MeshStandardMaterial({ color: 0x1e2a50, emissive: 0x63f5de, emissiveIntensity: 0.35 }));
    root.add(cyl(0.275, 0.275, 0.07, 20, band, 0, 1.2, 0));
    root.add(cyl(0.16, 0.21, 0.1, 18, concrete, 0, 1.27, 0));
    root.add(cyl(0.012, 0.03, 0.48, 8, std(0xd9d9d9), 0, 1.37, 0));
    const tip = addLit(new THREE.MeshStandardMaterial({ color: 0xff4d5e, emissive: 0xff4d5e, emissiveIntensity: 0.6 }));
    root.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), tip, 0, 1.86, 0, false));
    const wm = addLit(windowMat('#7fa3c8', '#1d2a4c', 3, 7));
    root.add(tower(0.22, 0.5, 0.2, wm, 0.42, -0.25, 0xdfe8f2));
    root.add(tower(0.2, 0.36, 0.2, wm, -0.45, -0.2, 0xdfe8f2));
    const wm2 = addLit(windowMat('#f2e2c4', '#2a3156', 3, 5));
    root.add(tower(0.18, 0.28, 0.18, wm2, 0.5, 0.25));
    root.add(tower(0.2, 0.24, 0.16, wm2, -0.42, 0.3));
    // little sailboats on the plaza pond
    const pond = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 24), gloss(0x3fb5e8), 0.05, 0.125, 0.48, false);
    root.add(pond);
    for (const [bx, bz] of [[-0.03, 0.45], [0.13, 0.53]]) {
      root.add(box(0.07, 0.025, 0.03, std(0xffffff), bx, 0.135, bz));
      const sail = mesh(new THREE.ConeGeometry(0.03, 0.1, 3), std(0xffffff), bx, 0.21, bz);
      root.add(sail);
    }
    anchor.position.set(0, 1.9, 0);
    api.extra.band = band;
  } else if (id === 'sydney') {
    root.add(box(1.0, 0.1, 0.56, std(0xe3b98a), -0.05, 0.12, -0.05));
    const shellMat = addLit(gloss(0xfbfbf6, { side: THREE.DoubleSide, emissive: 0xffe2b0, emissiveIntensity: 0.05 }));
    const makeShell = (r, x, z, lean) => {
      const s = mesh(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI, 0, Math.PI / 2), shellMat, x, 0.22, z);
      s.rotation.set(0, -Math.PI / 2, 0);
      s.rotation.order = 'YZX';
      s.rotateZ(lean);
      s.scale.set(1, 1.35, 0.8);
      return s;
    };
    [[0.32, -0.32, 0.02, 0.35], [0.27, -0.06, 0.02, 0.3], [0.2, 0.15, 0.02, 0.25]].forEach(([r, x, z, l]) => root.add(makeShell(r, x, z, l)));
    [[0.24, -0.28, -0.22, 0.35], [0.19, -0.07, -0.22, 0.3], [0.14, 0.1, -0.22, 0.25]].forEach(([r, x, z, l]) => root.add(makeShell(r, x, z, l)));
    const steel = std(0x8b97a8, { metalness: 0.6, roughness: 0.35 });
    const arch = mesh(new THREE.TorusGeometry(0.42, 0.028, 8, 30, Math.PI), steel, 0.05, 0.12, 0.52);
    arch.scale.set(1, 0.75, 1);
    root.add(arch);
    root.add(box(1.05, 0.035, 0.1, steel, 0.05, 0.3, 0.52));
    root.add(box(0.08, 0.26, 0.12, std(0xd8c4a0), -0.48, 0.12, 0.52));
    root.add(box(0.08, 0.26, 0.12, std(0xd8c4a0), 0.58, 0.12, 0.52));
    const wm = addLit(windowMat('#c9d6e6', '#1d2a4c', 3, 8));
    root.add(tower(0.18, 0.62, 0.18, wm, 0.48, -0.35, 0xeef2f8));
    root.add(tower(0.16, 0.48, 0.16, wm, 0.62, -0.08, 0xeef2f8));
    root.add(tower(0.15, 0.4, 0.15, wm, -0.6, -0.32, 0xeef2f8));
    anchor.position.set(-0.1, 0.9, 0);
  } else if (id === 'tokyo') {
    const red = std(0xcf3a40, { roughness: 0.5 });
    const roof = std(0x3a3550, { roughness: 0.45, flatShading: true });
    let y = 0.12;
    for (let i = 0; i < 5; i++) {
      const w = 0.42 - i * 0.06;
      root.add(box(w, 0.13, w, red, 0, y, 0));
      const r = mesh(new THREE.ConeGeometry(w * 1.02, 0.12, 4), roof, 0, y + 0.18, 0);
      r.rotation.y = Math.PI / 4;
      root.add(r);
      y += 0.235;
    }
    const gold = std(0xffcf4d, { metalness: 0.7, roughness: 0.25 });
    root.add(cyl(0.012, 0.02, 0.36, 8, gold, 0, y, 0));
    for (let k = 0; k < 4; k++) {
      const ring = mesh(new THREE.TorusGeometry(0.04 - k * 0.006, 0.009, 6, 12), gold, 0, y + 0.06 + k * 0.06, 0, false);
      ring.rotation.x = Math.PI / 2;
      root.add(ring);
    }
    const fuji = mesh(new THREE.ConeGeometry(0.5, 0.62, 10), std(0x6f86c2, { flatShading: true }), 0.52, 0.12 + 0.31, -0.42);
    root.add(fuji);
    root.add(mesh(new THREE.ConeGeometry(0.21, 0.26, 10), std(0xf6f8ff, { flatShading: true }), 0.52, 0.12 + 0.62 - 0.11, -0.42));
    const torii = new THREE.Group();
    const tr = std(0xe2452f);
    torii.add(cyl(0.022, 0.026, 0.3, 8, tr, -0.13, 0, 0), cyl(0.022, 0.026, 0.3, 8, tr, 0.13, 0, 0));
    torii.add(box(0.38, 0.035, 0.05, std(0x2a2433), 0, 0.3, 0), box(0.32, 0.025, 0.04, tr, 0, 0.24, 0));
    torii.position.set(-0.45, 0.12, 0.42);
    torii.rotation.y = 0.5;
    root.add(torii);
    const lantern = addLit(new THREE.MeshStandardMaterial({ color: 0xffb07a, emissive: 0xff5a3c, emissiveIntensity: 0.45 }));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      root.add(cyl(0.008, 0.008, 0.12, 6, std(0x3a2a22), Math.cos(a) * 0.62, 0.12, Math.sin(a) * 0.62));
      root.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), lantern, Math.cos(a) * 0.62, 0.27, Math.sin(a) * 0.62, false));
    }
    anchor.position.set(0, y + 0.4, 0);
  } else if (id === 'dubai') {
    const steel = gloss(0xbfd3e6, { metalness: 0.55, roughness: 0.2 });
    const band = addLit(new THREE.MeshStandardMaterial({ color: 0x223050, emissive: 0xffd45e, emissiveIntensity: 0.3 }));
    let y = 0.12;
    const radii = [0.21, 0.18, 0.155, 0.13, 0.108, 0.088, 0.068, 0.05];
    radii.forEach((r, i) => {
      const h = 0.24 - i * 0.008;
      root.add(cyl(r * 0.86, r, h, 6, steel, 0, y, 0));
      root.add(cyl(r * 0.88, r * 0.88, 0.022, 6, band, 0, y + h, 0));
      y += h;
    });
    root.add(cyl(0.006, 0.03, 0.42, 6, steel, 0, y, 0));
    const sand = std(0xeac68c, { flatShading: true, roughness: 0.9 });
    for (const [x, z, s] of [[0.5, -0.35, 1], [-0.52, -0.3, 0.8], [0.55, 0.35, 0.7]]) {
      const d = mesh(new THREE.SphereGeometry(0.28, 10, 6), sand, x, 0.1, z);
      d.scale.set(s, 0.45 * s, s * 0.8);
      root.add(d);
    }
    for (const [x, z, s] of [[-0.42, 0.38, 1], [-0.6, 0.12, 0.8], [0.34, 0.5, 0.9]]) {
      const p = palm(s); p.position.set(x, 0.12, z); root.add(p);
    }
    anchor.position.set(0, y + 0.45, 0);
  } else if (id === 'paris') {
    const latC = document.createElement('canvas');
    latC.width = 64; latC.height = 64;
    const lc = latC.getContext('2d');
    lc.strokeStyle = '#ffffff';
    lc.lineWidth = 6;
    lc.beginPath(); lc.moveTo(0, 0); lc.lineTo(64, 64); lc.moveTo(64, 0); lc.lineTo(0, 64);
    lc.moveTo(0, 2); lc.lineTo(64, 2); lc.moveTo(0, 62); lc.lineTo(64, 62);
    lc.moveTo(2, 0); lc.lineTo(2, 64); lc.moveTo(62, 0); lc.lineTo(62, 64); lc.stroke();
    const latTex = new THREE.CanvasTexture(latC);
    latTex.wrapS = latTex.wrapT = THREE.RepeatWrapping;
    latTex.repeat.set(2, 9);
    const bronze = addLit(new THREE.MeshStandardMaterial({ color: 0x9a6a46, map: latTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.3, emissive: 0xffc46b, emissiveIntensity: 0.0 }));
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const yy = (k / 16) * 1.62;
      pts.push(new THREE.Vector2(0.42 * Math.exp(-yy * 2.3) + 0.03, yy));
    }
    const lathe = mesh(new THREE.LatheGeometry(pts, 4, Math.PI / 4), bronze, 0, 0.12, 0);
    root.add(lathe);
    const solid = std(0x8a5a3a, { roughness: 0.5 });
    root.add(box(0.44, 0.04, 0.44, solid, 0, 0.42, 0));
    root.add(box(0.22, 0.035, 0.22, solid, 0, 0.9, 0));
    const beacon = addLit(new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffd36b, emissiveIntensity: 0.5 }));
    root.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), beacon, 0, 1.78, 0, false));
    const cream = addLit(windowMat('#f1e4cc', '#40506e', 3, 3));
    const mans = std(0x5e6f8c, { flatShading: true });
    for (const [x, z, w] of [[-0.55, -0.3, 0.3], [0.55, -0.32, 0.28], [-0.55, 0.3, 0.26], [0.58, 0.28, 0.24]]) {
      root.add(box(w, 0.22, 0.2, cream, x, 0.12, z));
      const rf = mesh(new THREE.CylinderGeometry(w * 0.5, w * 0.62, 0.08, 4), mans, x, 0.38, z);
      rf.rotation.y = Math.PI / 4;
      rf.scale.set(1, 1, 0.7);
      root.add(rf);
    }
    anchor.position.set(0, 1.75, 0);
  } else if (id === 'london') {
    const white = std(0xf4f6fa, { metalness: 0.3, roughness: 0.35 });
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.78, -0.05);
    wheel.add(mesh(new THREE.TorusGeometry(0.52, 0.022, 8, 48), white, 0, 0, 0));
    wheel.add(mesh(new THREE.TorusGeometry(0.47, 0.01, 6, 48), white, 0, 0, 0));
    for (let k = 0; k < 12; k++) {
      const s = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 4), white, 0, 0, 0);
      s.geometry.translate(0, 0.25, 0);
      s.rotation.z = (k / 12) * Math.PI * 2;
      wheel.add(s);
    }
    const pod = addLit(new THREE.MeshStandardMaterial({ color: 0xbfe8ff, emissive: 0x6ec8ff, emissiveIntensity: 0.35, roughness: 0.2 }));
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const c = mesh(new THREE.CapsuleGeometry(0.03, 0.05, 4, 8), pod, Math.cos(a) * 0.53, Math.sin(a) * 0.53, 0.03, false);
      c.rotation.z = Math.PI / 2;
      wheel.add(c);
    }
    wheel.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), white, 0, 0, 0));
    root.add(wheel);
    for (const sx of [-1, 1]) {
      const leg = mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.72, 6), white, sx * 0.16, 0.45, -0.18);
      leg.rotation.set(-0.25, 0, sx * 0.22);
      root.add(leg);
    }
    const bus = new THREE.Group();
    const red = gloss(0xd9232e);
    const busWin = addLit(new THREE.MeshStandardMaterial({ color: 0x2a3050, emissive: 0xffd27a, emissiveIntensity: 0.3 }));
    bus.add(box(0.34, 0.2, 0.13, red, 0, 0.03, 0));
    bus.add(box(0.345, 0.04, 0.135, busWin, 0, 0.08, 0), box(0.345, 0.04, 0.135, busWin, 0, 0.16, 0));
    for (const wx of [-0.11, 0.11]) for (const wz of [-0.066, 0.066]) {
      const w = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10), std(0x1a1a22), wx, 0.03, wz);
      w.rotation.x = Math.PI / 2;
      bus.add(w);
    }
    bus.position.set(-0.38, 0.12, 0.45);
    bus.rotation.y = 0.35;
    root.add(bus);
    const stone = addLit(windowMat('#e9d8b4', '#3a3f62', 4, 4));
    root.add(tower(0.34, 0.26, 0.2, stone, 0.5, 0.32, 0xc9b48c));
    root.add(tower(0.24, 0.34, 0.2, stone, 0.58, -0.3, 0xc9b48c));
    root.add(tower(0.22, 0.22, 0.2, stone, -0.6, -0.28, 0xc9b48c));
    anchor.position.set(0, 1.4, 0);
    api.extra.wheel = wheel;
  } else if (id === 'rio') {
    const rock = std(0x6f9a5f, { flatShading: true, roughness: 0.85 });
    const d1 = mesh(new THREE.SphereGeometry(0.3, 12, 10), rock, -0.28, 0.12, -0.22);
    d1.scale.set(1, 2.3, 1);
    const d2 = mesh(new THREE.SphereGeometry(0.22, 12, 10), rock, 0.25, 0.12, -0.35);
    d2.scale.set(1, 1.6, 1);
    root.add(d1, d2);
    const cable = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.62, 4), std(0x333344), -0.02, 0.0, -0.28, false);
    cable.position.set(-0.02, 0.58, -0.28);
    cable.rotation.z = 1.2;
    root.add(cable);
    root.add(box(0.06, 0.04, 0.04, std(0xff5a5a), 0.05, 0.53, -0.28));
    root.add(box(1.45, 0.02, 0.38, std(0xf6e1a6), 0, 0.12, 0.42));
    const foam = mesh(new THREE.TorusGeometry(0.75, 0.02, 4, 40, Math.PI * 0.7), std(0xffffff, { emissive: 0xbfefff, emissiveIntensity: 0.2 }), 0, 0.135, 0.12, false);
    foam.rotation.set(Math.PI / 2, 0, Math.PI * 0.15);
    root.add(foam);
    const crowd = [];
    const whiteCloth = addLit(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2c0, emissiveIntensity: 0.05 }));
    const skins = [0xf1c7a0, 0xc68b5e, 0x8d5a3b, 0xe7b48a];
    for (let k = 0; k < 14; k++) {
      const p = new THREE.Group();
      p.add(mesh(new THREE.CapsuleGeometry(0.025, 0.05, 4, 6), whiteCloth, 0, 0.05, 0));
      p.add(mesh(new THREE.SphereGeometry(0.024, 8, 6), std(skins[k % 4]), 0, 0.12, 0));
      const x = -0.6 + (k % 7) * 0.2 + (k > 6 ? 0.1 : 0);
      const z = 0.36 + (k > 6 ? 0.12 : 0);
      p.position.set(x, 0.13, z);
      p.userData.phase = k * 0.7;
      crowd.push(p);
      root.add(p);
    }
    for (const [x, z, s] of [[0.62, 0.0, 0.9], [-0.66, 0.05, 0.8]]) { const pm = palm(s); pm.position.set(x, 0.12, z); root.add(pm); }
    const wm = addLit(windowMat('#f6efe2', '#2f3a5c', 3, 6));
    root.add(tower(0.16, 0.36, 0.16, wm, 0.45, 0.05, 0xffffff), tower(0.14, 0.3, 0.14, wm, -0.02, 0.05, 0xffffff));
    anchor.position.set(-0.28, 0.95, -0.22);
    api.extra.crowd = crowd;
  } else if (id === 'newyork') {
    const deco = addLit(windowMat('#c9c2b2', '#1f2848', 4, 10));
    let y = 0.12;
    for (const [w, h] of [[0.34, 0.42], [0.26, 0.42], [0.18, 0.28], [0.11, 0.16]]) {
      root.add(box(w, h, w * 0.85, deco, 0, y, 0));
      y += h;
    }
    root.add(cyl(0.008, 0.03, 0.28, 8, std(0xe6e6ee, { metalness: 0.7, roughness: 0.25 }), 0, y, 0));
    const glass = addLit(windowMat('#5d7598', '#16203c', 3, 9));
    const brick = addLit(windowMat('#b98f72', '#2a2a44', 3, 7));
    root.add(tower(0.2, 0.75, 0.2, glass, -0.4, -0.25, 0x8fa5c0), tower(0.18, 0.55, 0.18, brick, 0.38, -0.32, 0x9c7660));
    root.add(tower(0.16, 0.42, 0.16, glass, -0.58, 0.12), tower(0.2, 0.5, 0.18, brick, 0.4, 0.2));
    // Times Square ball drop pole
    root.add(cyl(0.008, 0.012, 0.42, 6, std(0xdddddd, { metalness: 0.6 }), 0.4, 0.62, 0.2));
    const ballMat = addLit(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x8a7dff, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.15, flatShading: true }));
    const ball = mesh(new THREE.IcosahedronGeometry(0.07, 1), ballMat, 0.4, 1.06, 0.2, false);
    root.add(ball);
    // Lady Liberty
    const lib = new THREE.Group();
    const mint = std(0x86cdb0, { flatShading: true });
    lib.add(box(0.13, 0.12, 0.13, std(0xb8ab92), 0, 0, 0));
    lib.add(cyl(0.025, 0.06, 0.22, 8, mint, 0, 0.12, 0));
    lib.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), mint, 0, 0.37, 0));
    const arm = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6), mint, 0.03, 0.4, 0);
    arm.rotation.z = -0.3;
    lib.add(arm);
    const torch = addLit(new THREE.MeshStandardMaterial({ color: 0xffd257, emissive: 0xffa21f, emissiveIntensity: 0.6 }));
    lib.add(mesh(new THREE.ConeGeometry(0.022, 0.05, 8), torch, 0.05, 0.48, 0, false));
    lib.position.set(-0.45, 0.12, 0.5);
    root.add(lib);
    anchor.position.set(0, 1.7, 0);
    api.extra.ball = ball;
    api.extra.ballTop = 1.06;
    api.extra.ballBottom = 0.7;
  } else if (id === 'sanfrancisco') {
    root.add(mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.02, 32), gloss(0x3a9fe0), 0, 0.125, 0.12, false));
    const gg = std(0xe2532d, { roughness: 0.45 });
    for (const tx of [-0.38, 0.38]) {
      for (const tz of [-0.07, 0.07]) root.add(box(0.04, 0.72, 0.04, gg, tx, 0.12, 0.12 + tz));
      for (const ty of [0.42, 0.6, 0.8]) root.add(box(0.04, 0.035, 0.18, gg, tx, ty, 0.12));
    }
    root.add(box(1.6, 0.035, 0.14, gg, 0, 0.3, 0.12));
    const cableMat = addLit(new THREE.MeshStandardMaterial({ color: 0xe2532d, emissive: 0xff9a5a, emissiveIntensity: 0.15 }));
    for (const cz of [-0.07, 0.07]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.8, 0.32, cz), new THREE.Vector3(-0.38, 0.84, cz), new THREE.Vector3(-0.19, 0.55, cz),
        new THREE.Vector3(0, 0.43, cz), new THREE.Vector3(0.19, 0.55, cz), new THREE.Vector3(0.38, 0.84, cz), new THREE.Vector3(0.8, 0.32, cz),
      ]);
      const c = mesh(new THREE.TubeGeometry(curve, 60, 0.008, 5, false), cableMat, 0, 0, 0.12, false);
      root.add(c);
    }
    const pastel = [0xffc2d1, 0xbfe3ff, 0xfff0a8, 0xc9f2d0, 0xe0ccff];
    const roofs = [0x6a5acd, 0x2f6fa8, 0xd45a6a, 0x3a9a7a, 0x8a4fbf];
    for (let k = 0; k < 5; k++) {
      const h = house(pastel[k], roofs[k], -0.4 + k * 0.2, -0.48, 1.0, 0);
      root.add(h);
      lightMats.push(h.userData.windowMat);
    }
    const hill = mesh(new THREE.SphereGeometry(0.4, 10, 8), std(0x7cc46c, { flatShading: true }), 0.55, 0.0, -0.45);
    hill.scale.set(1, 0.6, 0.7);
    root.add(hill);
    anchor.position.set(0, 1.05, 0.12);
    api.extra.cable = cableMat;
  } else if (id === 'honolulu') {
    const pts = [[0.72, 0], [0.58, 0.18], [0.42, 0.44], [0.33, 0.6], [0.25, 0.63], [0.17, 0.52], [0.0, 0.5]].map(([r, y]) => new THREE.Vector2(r, y));
    const volc = mesh(new THREE.LatheGeometry(pts, 14), std(0x6e9a52, { flatShading: true, roughness: 0.85 }), 0.05, 0.1, -0.2);
    root.add(volc);
    const lava = addLit(new THREE.MeshStandardMaterial({ color: 0xff8a3c, emissive: 0xff4d1f, emissiveIntensity: 0.9 }));
    root.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 16), lava, 0.05, 0.61, -0.2, false));
    root.add(box(1.4, 0.02, 0.36, std(0xf6e1a6), 0, 0.12, 0.45));
    for (const [x, z, s] of [[-0.55, 0.3, 1.1], [0.6, 0.25, 0.95], [-0.25, 0.55, 0.8]]) { const pm = palm(s); pm.position.set(x, 0.12, z); root.add(pm); }
    const boards = [0xff6fae, 0x6ff0ff, 0xffe066];
    boards.forEach((c, k) => {
      const b = mesh(new THREE.SphereGeometry(0.1, 10, 6), gloss(c), 0.1 + k * 0.12, 0.2, 0.52);
      b.scale.set(0.28, 1.0, 0.08);
      b.rotation.z = (k - 1) * 0.15;
      root.add(b);
    });
    const hut = new THREE.Group();
    hut.add(box(0.2, 0.12, 0.16, std(0xc99a62), 0, 0, 0));
    hut.add(mesh(new THREE.ConeGeometry(0.18, 0.14, 4), std(0xe6c27a, { flatShading: true }), 0, 0.19, 0));
    hut.children[1].rotation.y = Math.PI / 4;
    hut.position.set(0.55, 0.12, -0.15);
    root.add(hut);
    anchor.position.set(0.05, 0.75, -0.2);
    api.extra.lava = lava;
  }

  // Shared helpers -----------------------------------------------------------
  const baseIntensities = lightMats.map((m) => m.emissiveIntensity);
  api.pulse = 0;
  api.lit = false;
  api.hit = () => { api.pulse = 1; };
  api.update = (dt, t) => {
    api.pulse = Math.max(0, api.pulse - dt * 3.2);
    const s = 1 + Math.sin((1 - api.pulse) * Math.PI) * api.pulse * 0.12;
    root.scale.set(1 + (s - 1) * 0.6, s, 1 + (s - 1) * 0.6);
    const litBoost = api.lit ? 1 : 0;
    lightMats.forEach((m, k) => {
      const target = baseIntensities[k] + litBoost * 1.25 + api.pulse * 1.4;
      m.emissiveIntensity += (target - m.emissiveIntensity) * Math.min(1, dt * 6);
    });
    if (api.extra.band) api.extra.band.emissive.setHSL((t * 0.25) % 1, 0.8, 0.6);
    if (api.extra.wheel) api.extra.wheel.rotation.z -= dt * (0.15 + litBoost * 0.35 + api.pulse * 2.5);
    if (api.extra.crowd) {
      api.extra.crowd.forEach((p) => {
        const j = api.lit ? Math.max(0, Math.sin(t * 9 + p.userData.phase)) * 0.06 : 0;
        p.position.y = 0.13 + j + api.pulse * 0.08;
      });
    }
    if (api.extra.ball) {
      api.extra.ball.rotation.y += dt * 1.5;
      if (api.dropProgress === undefined) api.extra.ball.position.y = api.lit ? api.extra.ballBottom : api.extra.ballTop;
      else api.extra.ball.position.y = api.extra.ballTop + (api.extra.ballBottom - api.extra.ballTop) * api.dropProgress;
      api.extra.ball.material.emissive.setHSL((t * 0.4) % 1, 0.7, 0.6);
    }
    if (api.extra.cable && api.lit) api.extra.cable.emissive.setHSL(0.06 + Math.sin(t * 2) * 0.03, 1, 0.55);
  };
  root.add(anchor);
  return api;
}
