import * as THREE from '../vendor/three.module.min.js';
import { CITIES, SLOT_DEG } from './chart.js';

export const PLANET_R = 4.2;
export const TILT = -0.35; // pole tilted away from camera so cities ride over the top-front ridge
export const CITY_PLATEAU = PLANET_R + 0.12;
export const BEAM_ELEV = Math.PI / 3; // cities cross the beam at 60deg elevation

// ---------------------------------------------------------------------------
// Deterministic value-noise (no dependencies)
// ---------------------------------------------------------------------------
function hash3(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = smooth(x - xi), yf = smooth(y - yi), zf = smooth(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const c000 = hash3(xi, yi, zi), c100 = hash3(xi + 1, yi, zi);
  const c010 = hash3(xi, yi + 1, zi), c110 = hash3(xi + 1, yi + 1, zi);
  const c001 = hash3(xi, yi, zi + 1), c101 = hash3(xi + 1, yi, zi + 1);
  const c011 = hash3(xi, yi + 1, zi + 1), c111 = hash3(xi + 1, yi + 1, zi + 1);
  return l(l(l(c000, c100, xf), l(c010, c110, xf), yf), l(l(c001, c101, xf), l(c011, c111, xf), yf), zf);
}
function fbm(x, y, z) {
  let s = 0, a = 0.55, f = 1;
  for (let o = 0; o < 4; o++) {
    s += vnoise(x * f + 11.3, y * f + 7.1, z * f + 3.7) * a;
    f *= 2.07; a *= 0.5;
  }
  return s / 1.03;
}

export function cityLocalDir(i) {
  const lat = THREE.MathUtils.degToRad(CITIES[i].lat);
  const lon = THREE.MathUtils.degToRad(i * SLOT_DEG);
  return new THREE.Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
}

const CITY_DIRS = CITIES.map((_, i) => cityLocalDir(i));

// height field: >0 land, <0 sea. Also returns distance to nearest city.
function terrain(d) {
  let h = (fbm(d.x * 1.9, d.y * 1.9, d.z * 1.9) - 0.5) * 1.9 - 0.08;
  let nearest = 9, ci = -1;
  for (let i = 0; i < CITY_DIRS.length; i++) {
    const ang = Math.acos(Math.min(1, Math.max(-1, d.dot(CITY_DIRS[i]))));
    if (ang < nearest) { nearest = ang; ci = i; }
    h += Math.exp(-Math.pow(ang / 0.34, 2)) * 0.95;
  }
  const lat = Math.asin(Math.max(-1, Math.min(1, d.y)));
  if (Math.abs(lat) > 1.2) h = Math.max(h, 0.35); // polar ice caps
  return { h, nearest, ci, lat };
}

export function surfaceRadiusAt(d) {
  const t = terrain(d);
  return radiusFromTerrain(t);
}

function radiusFromTerrain(t) {
  let r;
  if (t.h > 0) r = PLANET_R + 0.05 + Math.min(t.h, 0.85) * 0.3;
  else r = PLANET_R - 0.04 + Math.max(t.h, -0.8) * 0.28;
  // flat city plateau
  const k = THREE.MathUtils.smoothstep(t.nearest, 0.2, 0.3);
  return CITY_PLATEAU * (1 - k) + r * k;
}

// basis: X = east, Y = up (normal), Z = south (faces the camera at the beam)
const _Y = new THREE.Vector3(0, 1, 0);
export function surfaceQuaternion(dir) {
  const up = dir.clone().normalize();
  let east = new THREE.Vector3().crossVectors(_Y, up);
  if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
  east.normalize();
  const south = new THREE.Vector3().crossVectors(east, up).normalize();
  const m = new THREE.Matrix4().makeBasis(east, up, south);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

export function placeOnSurface(obj, dir, lift = 0, yaw = 0) {
  const d = dir.clone().normalize();
  const r = surfaceRadiusAt(d) + lift;
  obj.position.copy(d).multiplyScalar(r);
  obj.quaternion.copy(surfaceQuaternion(d));
  if (yaw) obj.rotateY(yaw);
}

function makeCanvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,220,150,0.45)') {
  return makeCanvasTex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, inner);
    g.addColorStop(0.25, mid);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

export function makeRingTexture() {
  return makeCanvasTex(256, 256, (ctx) => {
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.lineWidth = 14;
    ctx.shadowColor = 'rgba(255,255,255,0.9)';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(128, 128, 98, 0, Math.PI * 2);
    ctx.stroke();
  });
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
export function createWorld(scene) {
  const glowTex = makeGlowTexture();
  const ringTex = makeRingTexture();

  // --- Sky dome gradient -----------------------------------------------------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {},
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vDir;
      void main(){
        float y = vDir.y;
        vec3 top = vec3(0.055,0.06,0.20);
        vec3 upper = vec3(0.16,0.12,0.40);
        vec3 hor = vec3(0.52,0.25,0.58);
        vec3 glow = vec3(1.0,0.56,0.50);
        vec3 c = mix(hor, upper, smoothstep(0.02, 0.32, y));
        c = mix(c, top, smoothstep(0.30, 0.85, y));
        c = mix(c, glow, (1.0 - smoothstep(-0.10, 0.10, y)) * 0.55 * smoothstep(-0.45, -0.05, y));
        c = mix(c, vec3(0.10,0.07,0.24), smoothstep(-0.1, -0.6, y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 20), skyMat);
  sky.renderOrder = -10;
  scene.add(sky);

  // nebula glows
  for (const [col, x, y, z, s] of [[0x6a4bff, 40, 38, -95, 90], [0xff5fa8, -55, 22, -100, 80], [0x3fd0ff, 10, 60, -90, 70]]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.set(x, y, z);
    sp.scale.set(s, s, 1);
    scene.add(sp);
  }

  // --- Stars ---------------------------------------------------------------------
  const STAR_N = 900;
  const sPos = new Float32Array(STAR_N * 3);
  const sSize = new Float32Array(STAR_N);
  const sPhase = new Float32Array(STAR_N);
  for (let i = 0; i < STAR_N; i++) {
    const u = Math.random() * 2 - 1;
    const y = 0.05 + Math.random() * 0.95;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(110);
    if (v.z > 40) v.z = -v.z; // keep stars mostly behind
    sPos.set([v.x, v.y, v.z], i * 3);
    sSize[i] = 0.35 + Math.pow(Math.random(), 3) * 1.6 + u * 0.02;
    sPhase[i] = Math.random() * 6.28;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 400 } },
    vertexShader: `attribute float aSize; attribute float aPhase; uniform float uTime; uniform float uScale; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vA = 0.55 + 0.45*sin(uTime*1.7 + aPhase);
      gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p);
      float a = smoothstep(0.5, 0.0, d); a = a*a; gl_FragColor = vec4(vec3(1.0,0.96,0.88)*a*vA, a*vA); }`,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // --- Moon ---------------------------------------------------------------------
  const moon = new THREE.Mesh(new THREE.SphereGeometry(3.4, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff1c9 }));
  moon.position.set(-22, 34, -80);
  scene.add(moon);
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe2a8, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  moonGlow.position.copy(moon.position);
  moonGlow.scale.set(30, 30, 1);
  scene.add(moonGlow);

  // --- Lights -------------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xb9c4ff, 0x4a2f6e, 1.05);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe0bd, 2.5);
  key.position.set(-7, 14, 12);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -6; key.shadow.camera.right = 6;
  key.shadow.camera.top = 7; key.shadow.camera.bottom = -3;
  key.shadow.camera.near = 4; key.shadow.camera.far = 34;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.02;
  key.target.position.set(0, 3.2, 1.5);
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x7fd6ff, 1.6);
  rim.position.set(9, 6, -10);
  scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0xff8fc8, 0.8);
  rim2.position.set(-10, 3, -8);
  scene.add(rim2);

  // --- Planet groups ------------------------------------------------------------
  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.x = TILT;
  scene.add(tiltGroup);
  const spinGroup = new THREE.Group();
  tiltGroup.add(spinGroup);

  // Land / sea-floor faceted mesh with per-face colors
  const geo = new THREE.IcosahedronGeometry(1, 34);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const terr = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const t = terrain(v);
    terr.push(t);
    const r = radiusFromTerrain(t);
    pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  const colors = new Float32Array(pos.count * 3);
  const cDeep = new THREE.Color(0x1b3f8f), cShallow = new THREE.Color(0x35c9d2), cSand = new THREE.Color(0xf3dc9e);
  const cGrass = new THREE.Color(0x6cc56f), cForest = new THREE.Color(0x3c9455), cRock = new THREE.Color(0x9a8f86), cSnow = new THREE.Color(0xf3f7ff);
  const cityCols = CITIES.map((c) => new THREE.Color(c.ground));
  const tmp = new THREE.Color();
  for (let f = 0; f < pos.count; f += 3) {
    const h = (terr[f].h + terr[f + 1].h + terr[f + 2].h) / 3;
    const near = Math.min(terr[f].nearest, terr[f + 1].nearest, terr[f + 2].nearest);
    const ci = terr[f].ci;
    const lat = Math.abs(terr[f].lat);
    const jitter = (hash3(f, 7, 3) - 0.5) * 0.06;
    if (h < -0.16) tmp.copy(cDeep).lerp(cShallow, Math.max(0, 1 + (h + 0.16) * 2.2));
    else if (h < 0) tmp.copy(cShallow).lerp(cSand, (h + 0.16) / 0.16 * 0.6);
    else if (lat > 1.15) tmp.copy(cSnow);
    else if (near < 0.24) tmp.copy(cityCols[ci]);
    else if (h < 0.07) tmp.copy(cSand);
    else if (h < 0.5) tmp.copy(cGrass).lerp(cForest, (h - 0.07) / 0.43);
    else if (h < 0.68) tmp.copy(cRock);
    else tmp.copy(cSnow);
    tmp.offsetHSL(0, 0, jitter);
    for (let k = 0; k < 3; k++) colors.set([tmp.r, tmp.g, tmp.b], (f + k) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const landMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0.0 });
  const land = new THREE.Mesh(geo, landMat);
  land.receiveShadow = true;
  spinGroup.add(land);

  // translucent glossy ocean shell
  const ocean = new THREE.Mesh(
    new THREE.IcosahedronGeometry(PLANET_R + 0.015, 16),
    new THREE.MeshPhysicalMaterial({ color: 0x2f8ee6, transparent: true, opacity: 0.58, roughness: 0.16, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.2, flatShading: true })
  );
  ocean.receiveShadow = true;
  spinGroup.add(ocean);

  // atmosphere fresnel rim
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(PLANET_R * 1.12, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV; void main(){ float f = pow(max(0.0, 0.78 + dot(vN, vV)), 3.0); vec3 c = mix(vec3(0.45,0.75,1.0), vec3(1.0,0.6,0.9), 0.35); gl_FragColor = vec4(c*f*0.9, f); }`,
    })
  );
  tiltGroup.add(atmo);

  // --- Decor: trees and houses (instanced) --------------------------------------
  const pineGeo = new THREE.ConeGeometry(0.085, 0.26, 6);
  pineGeo.translate(0, 0.13, 0);
  const roundGeo = new THREE.IcosahedronGeometry(0.085, 0);
  roundGeo.translate(0, 0.12, 0);
  const houseGeo = new THREE.BoxGeometry(0.11, 0.09, 0.1);
  houseGeo.translate(0, 0.045, 0);
  const roofGeo = new THREE.ConeGeometry(0.095, 0.07, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 0.125, 0);
  const pineMesh = new THREE.InstancedMesh(pineGeo, new THREE.MeshStandardMaterial({ color: 0x2f8a52, flatShading: true, roughness: 0.8 }), 260);
  const roundMesh = new THREE.InstancedMesh(roundGeo, new THREE.MeshStandardMaterial({ color: 0x55b85e, flatShading: true, roughness: 0.8 }), 200);
  const houseMesh = new THREE.InstancedMesh(houseGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), 160);
  const roofMesh = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, flatShading: true }), 160);
  for (const m of [pineMesh, roundMesh, houseMesh, roofMesh]) { m.castShadow = true; m.receiveShadow = true; }
  let nPine = 0, nRound = 0, nHouse = 0;
  const dummy = new THREE.Object3D();
  const houseCols = [0xfff2dc, 0xffd9c2, 0xd8f0ff, 0xfff6b8, 0xe6dcff];
  const roofCols = [0xe0525e, 0x4f7fd8, 0x3fae8f, 0xf29a3a, 0x8f5ad8];
  let guard = 0;
  while ((nPine < 260 || nRound < 200 || nHouse < 160) && guard++ < 20000) {
    v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    if (v.lengthSq() > 1 || v.lengthSq() < 0.01) continue;
    v.normalize();
    const t = terrain(v);
    if (t.h < 0.06 || Math.abs(t.lat) > 1.1) continue;
    if (t.nearest < 0.2) continue;
    const r = radiusFromTerrain(t) - 0.012;
    dummy.position.copy(v).multiplyScalar(r);
    dummy.quaternion.copy(surfaceQuaternion(v));
    dummy.rotateY(Math.random() * 6.28);
    const s = 0.75 + Math.random() * 0.6;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    if (t.nearest < 0.46 && nHouse < 160 && Math.random() < 0.75) {
      houseMesh.setMatrixAt(nHouse, dummy.matrix);
      roofMesh.setMatrixAt(nHouse, dummy.matrix);
      houseMesh.setColorAt(nHouse, tmp.setHex(houseCols[nHouse % houseCols.length]));
      roofMesh.setColorAt(nHouse, tmp.setHex(roofCols[(nHouse * 3) % roofCols.length]));
      nHouse++;
    } else if (Math.abs(t.lat) > 0.62 || t.h > 0.4) {
      if (nPine < 260) { pineMesh.setMatrixAt(nPine++, dummy.matrix); }
    } else if (nRound < 200) {
      roundMesh.setMatrixAt(nRound++, dummy.matrix);
    }
  }
  pineMesh.count = nPine; roundMesh.count = nRound; houseMesh.count = nHouse; roofMesh.count = nHouse;
  spinGroup.add(pineMesh, roundMesh, houseMesh, roofMesh);

  // --- Clouds -------------------------------------------------------------------
  const cloudGroup = new THREE.Group();
  tiltGroup.add(cloudGroup);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x6d6fc0, emissiveIntensity: 0.22, flatShading: true, roughness: 0.9 });
  const puffGeo = new THREE.IcosahedronGeometry(0.22, 1);
  for (let i = 0; i < 11; i++) {
    const c = new THREE.Group();
    const n = 3 + (i % 3);
    for (let k = 0; k < n; k++) {
      const p = new THREE.Mesh(puffGeo, cloudMat);
      p.position.set((k - n / 2) * 0.2, Math.sin(k * 1.7) * 0.05, (k % 2) * 0.08);
      const s = 0.75 + ((k * 37) % 10) / 18;
      p.scale.set(s, s * 0.8, s);
      c.add(p);
    }
    const lat = i % 2 === 0 ? THREE.MathUtils.degToRad(-8 + (i % 4) * 5) : THREE.MathUtils.degToRad(64 + (i % 3) * 6);
    const lon = (i / 11) * Math.PI * 2;
    const d = new THREE.Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
    c.position.copy(d).multiplyScalar(PLANET_R + 0.85 + (i % 3) * 0.12);
    c.quaternion.copy(surfaceQuaternion(d));
    cloudGroup.add(c);
  }

  // --- City ground glow pools (light up when a city celebrates) -----------------
  const cityGlows = CITIES.map((city, i) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 1.9),
      new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffc46b, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    m.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    placeOnSurface(holder, CITY_DIRS[i], 0.02);
    holder.add(m);
    spinGroup.add(holder);
    return m;
  });

  // --- Midnight meridian, beam and target star (world-fixed) ---------------------
  const beamGroup = new THREE.Group();
  scene.add(beamGroup);
  const n = new THREE.Vector3(0, Math.sin(BEAM_ELEV), Math.cos(BEAM_ELEV));
  const beamBase = n.clone().multiplyScalar(CITY_PLATEAU);
  const starPos = beamBase.clone().addScaledVector(n, 2.55);

  // meridian arc on the planet surface (great circle in the x=0 plane)
  const arcPts = [];
  for (let k = 0; k <= 40; k++) {
    const e = THREE.MathUtils.degToRad(38 + k * 1.6);
    arcPts.push(new THREE.Vector3(0, Math.sin(e), Math.cos(e)).multiplyScalar(PLANET_R + 0.2));
  }
  const arc = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPts), 80, 0.022, 6, false),
    new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.85 })
  );
  beamGroup.add(arc);

  // beam column
  const beamH = starPos.distanceTo(beamBase);
  const beamGeo = new THREE.CylinderGeometry(0.16, 0.5, beamH, 24, 1, true);
  beamGeo.translate(0, beamH / 2, 0);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uBoost: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; uniform float uBoost;
      void main(){ float edge = pow(1.0 - abs(dot(vN, vV)), 1.6); float fade = (1.0 - vUv.y) * 0.85 + 0.15;
      float stripes = 0.65 + 0.35 * sin(vUv.y * 22.0 - uTime * 5.0);
      float a = (0.18 + edge * 0.55) * fade * stripes * (0.75 + uBoost);
      gl_FragColor = vec4(vec3(1.0, 0.78, 0.38) * a, a); }`,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.copy(beamBase);
  beam.quaternion.setFromUnitVectors(_Y, n);
  beamGroup.add(beam);

  // landing ring on the surface where the city must be at midnight
  const spotRing = new THREE.Mesh(
    new THREE.RingGeometry(0.78, 0.9, 48),
    new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
  );
  spotRing.position.copy(beamBase).addScaledVector(n, 0.06);
  spotRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  beamGroup.add(spotRing);

  // target star
  const shape = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
    const r = k % 2 === 0 ? 0.42 : 0.19;
    if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const starGeo3 = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
  starGeo3.center();
  const starMesh = new THREE.Mesh(starGeo3, new THREE.MeshStandardMaterial({ color: 0xffd257, emissive: 0xffa21f, emissiveIntensity: 0.85, metalness: 0.55, roughness: 0.25 }));
  const starHolder = new THREE.Group();
  starHolder.position.copy(starPos);
  starHolder.add(starMesh);
  const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffcf6b, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  starGlow.scale.set(2.6, 2.6, 1);
  starHolder.add(starGlow);
  scene.add(starHolder);

  return {
    tiltGroup, spinGroup, cloudGroup, stars, starMat, beamMat, spotRing, starHolder, starMesh, starGlow,
    starPos, beamBase, beamNormal: n, cityGlows, hemi, key, glowTex, ringTex, cityDirs: CITY_DIRS,
  };
}
