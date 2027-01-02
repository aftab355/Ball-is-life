// The 6ix Tycoon 3D world: Toronto by the lake around the board, original game pieces, dice,
// buildings that rise on owned streets, a cinematic follow camera and the animation engine.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const TILE_H = 0.16;
const FONT = 'Montserrat, system-ui, sans-serif';
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

// The four characters come first; the rest unlock when more than 4 people play.
export const CHARACTERS = ['dwarf', 'rogue', 'car', 'queen', 'hermes'];
export const TOKEN_KINDS = [...CHARACTERS, 'bust', 'balloon', 'rocket', 'racquet', 'crown', 'sailboat', 'diamond', 'ufo', 'icecream'];
export const TOKEN_EMOJI = { balloon: '🎈', rocket: '🚀', racquet: '🎾', crown: '👑', sailboat: '⛵', diamond: '💎', ufo: '🛸', icecream: '🍦', bust: '🗿', dwarf: '🔨', rogue: '🗡️', car: '🏎️', queen: '♛', hermes: '🏛️' };
export const TOKEN_NAMES = { balloon: 'Balloon', rocket: 'Rocket', racquet: 'Racquet', crown: 'Crown', sailboat: 'Sailboat', diamond: 'Diamond', ufo: 'UFO', icecream: 'Ice cream', bust: 'Chrome Aftab', dwarf: 'Dwarf Warrior', rogue: 'Hooded Rogue', car: 'Roadster', queen: 'Queen', hermes: 'Hermes' };

// The living board (Finance): the open ring of spaces (null = the usual 32) and the pop-up lots, which sit
// on the pavement just outside the space they open beside.
let RING = null;
const POP_HOST = {};
const nxt = (p, d) => { if (RING) { const k = RING.indexOf(p); if (k >= 0) return RING[(k + d + RING.length) % RING.length]; } return p >= 32 ? (d > 0 ? ((POP_HOST[p] ?? 0) + 1) % 32 : POP_HOST[p] ?? 0) : (p + d + 32) % 32; };
const POP_OUT = 1.32;
// Position, size and facing of each of the 32 spaces. Text faces whoever sits on that side.
export function tileInfo(i) {
  if (i >= 32) {
    const h = tileInfo(POP_HOST[i] ?? 3);
    const [ox, oz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][h.side];
    return { x: h.x + ox * POP_OUT, z: h.z + oz * POP_OUT, w: 0.86, d: 0.6, rot: h.rot, corner: false, side: h.side, popup: true };
  }
  const side = Math.floor(i / 8);
  const k = i % 8;
  const rot = [0, -Math.PI / 2, Math.PI, Math.PI / 2][side];
  if (k === 0) {
    const [x, z] = [[4.2, 4.2], [-4.2, 4.2], [-4.2, -4.2], [4.2, -4.2]][side];
    return { x, z, w: 1.4, d: 1.4, rot, corner: true, side };
  }
  const t = 3.5 - (k - 0.5);
  const [x, z] = [[t, 4.2], [-4.2, t], [-t, -4.2], [4.2, -t]][side];
  return { x, z, w: 1.0, d: 1.4, rot, corner: false, side };
}

// ---------- canvas textures ----------
// willReadFrequently keeps these canvases in ordinary memory. GPU-backed canvases can be
// dropped by mobile browsers under memory pressure (e.g. right after a reload), which
// turned every painted surface black.
function canvasTex(w, h, draw, renderer) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true }), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (renderer) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function wrapText(g, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (g.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function tileTexture(sp, info, renderer) {
  return canvasTex(info.corner ? 400 : 286, 400, (g, W, H) => {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#eef1f6');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#c9cfdb'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
    g.textAlign = 'center';
    let y;
    if (sp.color) {
      g.fillStyle = sp.color; g.fillRect(6, 6, W - 12, 92);
      g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(6, 6, W - 12, 30);
      y = 148;
    } else {
      g.font = `${info.corner ? 150 : 100}px ${EMOJI_FONT}`;
      g.fillText(sp.icon || '', W / 2, info.corner ? 200 : 140);
      y = info.corner ? 285 : 200;
    }
    g.fillStyle = '#1f2440';
    g.font = `700 ${info.corner ? 50 : 40}px ${FONT}`;
    wrapText(g, sp.name.toUpperCase(), W - 34).slice(0, 3).forEach((l, k) => g.fillText(l, W / 2, y + k * 44));
    if (sp.price) {
      g.fillStyle = '#ffcf40';
      g.beginPath(); g.arc(W / 2 - 58, H - 42, 17, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#9a6b00'; g.font = `700 22px ${FONT}`; g.fillText('$', W / 2 - 58, H - 34);
      g.fillStyle = '#2a2f4a'; g.font = `600 36px ${FONT}`; g.textAlign = 'left';
      g.fillText(`${sp.price}`, W / 2 - 32, H - 29);
    }
  }, renderer);
}

const SKIES = {
  day: ['#2f8fff', '#8fd0ff', '#e6f7ff'],
  sunset: ['#3b2a7a', '#ff7e5f', '#ffd29a'],
  night: ['#050a24', '#14214f', '#2c3a6e'],
};
function skyTexture(mode = 'day') {
  const [a, b, c] = SKIES[mode];
  return canvasTex(4, 512, (g, W, H) => {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, a); grad.addColorStop(0.55, b); grad.addColorStop(1, c);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
  });
}

function windowsTexture(lit) {
  const tex = canvasTex(64, 128, (g, W, H) => {
    g.fillStyle = lit ? '#000000' : '#e8edf5'; g.fillRect(0, 0, W, H);
    for (let y = 8; y < H - 6; y += 14) for (let x = 6; x < W - 6; x += 14) {
      g.fillStyle = lit ? (Math.random() < 0.6 ? '#ffd27a' : '#000000') : (Math.random() < 0.15 ? '#9fc6ff' : '#5a7bb5');
      g.fillRect(x, y, 8, 9);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function plazaTexture(renderer) {
  return canvasTex(1024, 1024, (g, S) => {
    g.fillStyle = '#86cf63'; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(40,110,40,${Math.random() * 0.12})`; g.fillRect(Math.random() * S, Math.random() * S, 6, 6); }
    g.fillStyle = '#efe6d2';
    g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.26, 0, Math.PI * 2); g.fill();
    g.lineWidth = 56; g.strokeStyle = '#efe6d2';
    g.beginPath(); g.moveTo(S * 0.5, S * 0.08); g.lineTo(S * 0.5, S * 0.92); g.moveTo(S * 0.08, S * 0.5); g.lineTo(S * 0.92, S * 0.5); g.stroke();
    g.strokeStyle = '#d8ccb0'; g.lineWidth = 6;
    g.beginPath(); g.arc(S * 0.5, S * 0.5, S * 0.26, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(S / 2, S / 2); g.rotate(-Math.PI / 4);
    g.fillStyle = '#ff5a5f'; g.strokeStyle = '#fff'; g.lineWidth = 10;
    g.beginPath(); g.roundRect(-300, 120, 600, 120, 26); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = `700 92px ${FONT}`;
    g.fillText('THE 6IX', 0, 212);
    g.restore();
  }, renderer);
}

function dieFace(n) {
  return canvasTex(128, 128, (g, S) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = n === 1 ? '#ef233c' : '#1f2440';
    const p = { 1: [[0.5, 0.5]], 2: [[0.27, 0.27], [0.73, 0.73]], 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
      4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]], 5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
      6: [[0.28, 0.23], [0.72, 0.23], [0.28, 0.5], [0.72, 0.5], [0.28, 0.77], [0.72, 0.77]] }[n];
    for (const [x, y] of p) { g.beginPath(); g.arc(x * S, y * S, S * (n === 1 ? 0.13 : 0.085), 0, Math.PI * 2); g.fill(); }
  });
}

// Box face order is +x, -x, +y, -y, +z, -z. Opposite faces add up to 7.
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_UP = { 1: [0, 0], 6: [Math.PI, 0], 2: [-Math.PI / 2, 0], 5: [Math.PI / 2, 0], 3: [0, Math.PI / 2], 4: [0, -Math.PI / 2] };

// Name tags are sized to their text, so long names never get cut off (very long ones get an "…").
function labelSprite(text, color, isMe) {
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `700 44px ${FONT}`;
  let shown = text;
  while (measure.measureText(shown).width > 520 && shown.length > 4) shown = shown.slice(0, -2) + '…';
  const textW = Math.ceil(measure.measureText(shown).width);
  const W = textW + 72;
  const H = 96;
  const tex = canvasTex(W, H, (g) => {
    g.font = `700 44px ${FONT}`;
    g.fillStyle = isMe ? '#ffffff' : 'rgba(20,24,48,.88)';
    g.beginPath(); g.roundRect(6, 10, W - 12, 70, 35); g.fill();
    g.lineWidth = 7; g.strokeStyle = color; g.stroke();
    g.fillStyle = isMe ? '#1f2440' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(shown, W / 2, 47);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  // smaller on phones so name tags don't crowd the board; width follows the text
  const k = Math.min(window.innerWidth, window.innerHeight) < 600 ? 0.78 : 1;
  sp.scale.set((W / H) * 0.2 * k, 0.2 * k, 1);
  sp.renderOrder = 10;
  return sp;
}

// ---------- original game pieces ----------
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.2, ...extra });
const GOLD = () => std('#ffc93c', { metalness: 0.8, roughness: 0.25 });
// Game pieces are cast in polished pewter, like classic metal board-game pieces.
const PEWTER = new THREE.MeshStandardMaterial({ color: '#d2d5dc', metalness: 1, roughness: 0.22 });
const PEWTER_DARK = new THREE.MeshStandardMaterial({ color: '#9a9fab', metalness: 1, roughness: 0.32 });
PEWTER.userData.keep = true;
PEWTER_DARK.userData.keep = true;

// Free the GPU memory of 3D objects we replace (buildings, name plates, flags), so long games on
// phones don't slowly fill graphics memory. Cached textures (keepMaps) and shared materials stay.
function disposeTree(root, keepMaps = false) {
  root.traverse((o) => {
    if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m.userData && m.userData.keep) continue;
      if (!keepMaps) { if (m.map) m.map.dispose(); if (m.emissiveMap) m.emissiveMap.dispose(); }
      m.dispose();
    }
  });
}
const WHITE = () => std('#ffffff', { roughness: 0.4 });
// Sculpted figurine pieces (see models/pieces/CREDITS.md), cut down to ~9k triangles each. They load in the
// background: until a figure arrives its piece is a plain plinth, then the sculpture appears on it.
// Hermes (war armour statue) is cast in a pale lilac silver instead of the usual pewter
const LILAC_SILVER = new THREE.MeshStandardMaterial({ color: '#d4c8ec', metalness: 0.9, roughness: 0.26 });
const FIGURES = { dwarf: { h: 0.72 }, rogue: { h: 0.74 }, car: { h: 0.4 }, queen: { h: 0.78 }, hermes: { h: 0.78, mat: LILAC_SILVER } };
const figureWait = [];
Object.keys(FIGURES).forEach((k) => {
  new GLTFLoader().load(`/tycoon/models/pieces/${k}.glb`, (gl) => {
    let geo = null;
    gl.scene.traverse((o) => { if (o.isMesh && !geo) geo = o.geometry; });
    // fit by height, but never wider than a piece's footprint (the roadster is long and low)
    geo.computeBoundingBox();
    const sz = geo.boundingBox.getSize(new THREE.Vector3());
    FIGURES[k].scale = Math.min(FIGURES[k].h / sz.y, 0.52 / Math.max(sz.x, sz.z));
    FIGURES[k].geo = geo;
    figureWait.filter((w) => w.kind === k).forEach((w) => fillFigure(w.g, k));
  });
});
function fillFigure(g, kind) {
  const f = FIGURES[kind];
  if (!f.geo || g.userData.filled) return;
  g.userData.filled = true;
  const m = new THREE.Mesh(f.geo, f.mat || PEWTER);
  m.scale.setScalar(f.scale);
  m.position.y = 0.053; // stands on the player-colour band, not through it
  m.castShadow = true;
  m.userData.sharedGeo = true;
  g.add(m);
}
function figureToken(kind) {
  const g = new THREE.Group();
  if (FIGURES[kind].geo) fillFigure(g, kind); else figureWait.push({ g, kind });
  return g;
}
function makeToken(kind, color) {
  const g = kind === 'bust' ? chromeBust() : FIGURES[kind] ? figureToken(kind) : buildToken(kind, color);
  if (kind !== 'bust' && !FIGURES[kind]) g.traverse((m) => {
    if (!m.isMesh || (m.material && m.material.transparent)) return;
    const c = m.material.color;
    m.material = c && c.r + c.g + c.b < 1.2 ? PEWTER_DARK : PEWTER;
  });
  // the base: pewter plinth with an enamel band in the player's colour
  const bust = kind === 'bust';
  const band = new THREE.Mesh(bust ? new THREE.CylinderGeometry(0.132, 0.132, 0.018, 40) : new THREE.CylinderGeometry(0.225, 0.235, 0.035, 32), new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.1, emissive: color, emissiveIntensity: 0.15 }));
  band.position.y = bust ? 0.04 : 0.035;
  band.castShadow = true;
  g.add(band);
  return g;
}

// "Chrome Aftab": a mirror-polished bust (swept-up messy hair, rectangular glasses, beard, the pout)
// on the usual plinth. Mirror chrome picks up the city around it, like a liquid-metal statue.
const CHROME = new THREE.MeshStandardMaterial({ color: '#e8edf5', metalness: 1, roughness: 0.16 });
const CHROME_BRUSHED = new THREE.MeshStandardMaterial({ color: '#2b2f37', metalness: 0.85, roughness: 0.42 });
const GUNMETAL = new THREE.MeshStandardMaterial({ color: '#3b3f48', metalness: 1, roughness: 0.22 });
[CHROME, CHROME_BRUSHED, GUNMETAL].forEach((m) => { m.userData.keep = true; });
function chromeBust() {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  // slim gunmetal pedestal, then narrow chrome shoulders: a statuette, not a head on a plate
  add(new THREE.CylinderGeometry(0.1, 0.13, 0.05, 40), GUNMETAL, 0, 0.025, 0);
  add(new THREE.CylinderGeometry(0.06, 0.085, 0.08, 40), GUNMETAL, 0, 0.09, 0);
  add(new THREE.SphereGeometry(0.15, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), CHROME, 0, 0.125, 0, 0.95, 0.5, 0.6);
  add(new THREE.CylinderGeometry(0.045, 0.055, 0.08, 24), CHROME, 0, 0.18, 0);
  // head: a little wider at the cheeks
  const headY = 0.31;
  add(new THREE.SphereGeometry(0.1, 32, 24), CHROME, 0, headY, 0, 0.92, 1.12, 0.98);
  // beard: a brushed-metal shell around the jaw and chin
  add(new THREE.SphereGeometry(0.104, 28, 16, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.42), CHROME_BRUSHED, 0, headY - 0.005, 0.006, 0.95, 1.12, 1.0);
  // the pout
  add(new THREE.CapsuleGeometry(0.014, 0.034, 6, 12), CHROME, 0, headY - 0.052, 0.094, 1, 1, 1.1, 0, 0, Math.PI / 2);
  add(new THREE.CapsuleGeometry(0.012, 0.03, 6, 12), CHROME, 0, headY - 0.07, 0.09, 1, 1, 1, 0, 0, Math.PI / 2);
  // nose and ears
  add(new THREE.ConeGeometry(0.016, 0.05, 12), CHROME, 0, headY - 0.005, 0.1, 1, 1, 1, Math.PI / 2.2, 0, 0);
  for (const x of [-0.093, 0.093]) add(new THREE.SphereGeometry(0.02, 12, 10), CHROME, x, headY, -0.005, 0.5, 1, 0.8);
  // glasses: two rectangular frames, a bridge and the arms
  for (const x of [-0.043, 0.043]) {
    const frame = new THREE.Group();
    const bar = (w, h, px, py) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.008), GUNMETAL); b.position.set(px, py, 0); b.castShadow = true; frame.add(b); };
    bar(0.066, 0.008, 0, 0.021); bar(0.066, 0.008, 0, -0.021); bar(0.008, 0.046, -0.031, 0); bar(0.008, 0.046, 0.031, 0);
    frame.position.set(x, headY + 0.022, 0.098);
    g.add(frame);
  }
  add(new THREE.BoxGeometry(0.022, 0.006, 0.006), GUNMETAL, 0, headY + 0.03, 0.1);
  for (const x of [-0.077, 0.077]) add(new THREE.BoxGeometry(0.006, 0.006, 0.1), GUNMETAL, x, headY + 0.03, 0.05);
  // hair: big, messy and swept up and back, built from tufts
  const tufts = [
    [0, 0.085, -0.01, 1.25, 0.5, 1.1, -0.3, 0, 0], [-0.05, 0.08, 0.02, 0.8, 0.45, 0.9, -0.5, 0, 0.35], [0.05, 0.085, 0.02, 0.8, 0.5, 0.9, -0.5, 0, -0.35],
    [-0.02, 0.1, 0.05, 0.6, 0.42, 0.7, -0.9, 0.2, 0.2], [0.03, 0.105, 0.045, 0.6, 0.4, 0.7, -1.0, -0.3, -0.2], [0, 0.11, 0.065, 0.45, 0.35, 0.6, -1.25, 0, 0],
    [-0.075, 0.05, -0.01, 0.45, 0.55, 0.8, 0, 0, 0.5], [0.075, 0.05, -0.01, 0.45, 0.55, 0.8, 0, 0, -0.5], [0, 0.06, -0.06, 1.0, 0.6, 0.6, 0.4, 0, 0],
  ];
  for (const [x, y, z, sx, sy, sz, rx, ry, rz] of tufts) add(new THREE.SphereGeometry(0.075, 16, 12), CHROME_BRUSHED, x, headY + y, z, sx, sy, sz, rx, ry, rz);
  g.scale.setScalar(1.35);
  return g;
}

function buildToken(kind, color) {
  const g = new THREE.Group();
  const main = std(color);
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.2, 0.22, 0.06, 28), GOLD(), 0, 0.03).receiveShadow = true;
  switch (kind) {
    case 'balloon': {
      add(new THREE.SphereGeometry(0.2, 24, 18), main, 0, 0.5).scale.set(1, 1.15, 1);
      add(new THREE.ConeGeometry(0.12, 0.14, 16), main, 0, 0.3).rotation.x = Math.PI;
      add(new THREE.BoxGeometry(0.1, 0.08, 0.1), std('#a0703a'), 0, 0.16);
      for (const a of [0, 1, 2, 3]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.12), WHITE(), Math.cos(a * 1.57) * 0.05, 0.23, Math.sin(a * 1.57) * 0.05);
      add(new THREE.TorusGeometry(0.2, 0.02, 8, 24), WHITE(), 0, 0.5).rotation.x = Math.PI / 2;
      break;
    }
    case 'rocket': {
      add(new THREE.CylinderGeometry(0.09, 0.1, 0.36, 20), WHITE(), 0, 0.3);
      add(new THREE.ConeGeometry(0.09, 0.18, 20), main, 0, 0.57);
      for (const a of [0, 2.09, 4.19]) add(new THREE.BoxGeometry(0.02, 0.14, 0.12), main, Math.cos(a) * 0.1, 0.16, Math.sin(a) * 0.1).rotation.y = -a;
      add(new THREE.TorusGeometry(0.04, 0.012, 8, 16), GOLD(), 0, 0.36, 0.095);
      add(new THREE.SphereGeometry(0.035, 12, 10), std('#7fd3ff', { metalness: 0.5 }), 0, 0.36, 0.09);
      break;
    }
    case 'sailboat': {
      const hull = add(new THREE.CylinderGeometry(0.2, 0.12, 0.1, 4, 1), main, 0, 0.12);
      hull.rotation.y = Math.PI / 4; hull.scale.set(1.3, 1, 0.6);
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.5), GOLD(), 0, 0.42);
      const sailShape = new THREE.Shape(); sailShape.moveTo(0, 0); sailShape.lineTo(0, 0.42); sailShape.lineTo(0.24, 0.02); sailShape.lineTo(0, 0);
      add(new THREE.ShapeGeometry(sailShape), std('#ffffff', { side: THREE.DoubleSide }), 0.015, 0.2, 0).rotation.y = Math.PI / 2;
      add(new THREE.BoxGeometry(0.02, 0.06, 0.08), main, 0, 0.66, 0.04);
      break;
    }
    case 'crown': {
      add(new THREE.CylinderGeometry(0.17, 0.15, 0.16, 24, 1, true), std('#ffc93c', { metalness: 0.8, roughness: 0.25, side: THREE.DoubleSide }), 0, 0.15);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        add(new THREE.ConeGeometry(0.05, 0.14, 8), GOLD(), Math.cos(a) * 0.16, 0.3, Math.sin(a) * 0.16);
        add(new THREE.SphereGeometry(0.025, 10, 8), main, Math.cos(a) * 0.165, 0.38, Math.sin(a) * 0.165);
      }
      add(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 24), main, 0, 0.1);
      add(new THREE.SphereGeometry(0.1, 16, 12), std(color, { roughness: 0.6 }), 0, 0.17).scale.y = 0.6;
      break;
    }
    case 'racquet': {
      add(new THREE.TorusGeometry(0.15, 0.025, 10, 28), main, 0, 0.5).scale.set(0.85, 1.1, 1);
      add(new THREE.CircleGeometry(0.13, 20), std('#ffffff', { transparent: true, opacity: 0.55, side: THREE.DoubleSide }), 0, 0.5).scale.set(0.85, 1.1, 1);
      add(new THREE.CylinderGeometry(0.022, 0.026, 0.26, 10), std('#1f2440'), 0, 0.22);
      add(new THREE.SphereGeometry(0.06, 14, 10), std('#d7f542', { roughness: 0.8 }), 0.13, 0.11, 0.05);
      break;
    }
    case 'diamond': {
      add(new THREE.OctahedronGeometry(0.2, 0), std(color, { metalness: 0.3, roughness: 0.05, transparent: true, opacity: 0.92, flatShading: true }), 0, 0.36).scale.set(1, 1.3, 1);
      add(new THREE.CylinderGeometry(0.05, 0.08, 0.08, 16), GOLD(), 0, 0.09);
      break;
    }
    case 'ufo': {
      add(new THREE.SphereGeometry(0.22, 28, 12), std('#c8d2e0', { metalness: 0.8, roughness: 0.2 }), 0, 0.3).scale.y = 0.28;
      add(new THREE.SphereGeometry(0.1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), std('#9fe6ff', { transparent: true, opacity: 0.75, metalness: 0.2, roughness: 0.05 }), 0, 0.34);
      add(new THREE.TorusGeometry(0.2, 0.025, 8, 28), main, 0, 0.3).rotation.x = Math.PI / 2;
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; add(new THREE.SphereGeometry(0.02, 8, 6), std('#ffee88', { emissive: '#ffcc33', emissiveIntensity: 1 }), Math.cos(a) * 0.16, 0.27, Math.sin(a) * 0.16); }
      add(new THREE.CylinderGeometry(0.03, 0.06, 0.18, 12), main, 0, 0.14);
      break;
    }
    default: { // ice cream
      add(new THREE.ConeGeometry(0.11, 0.3, 18), std('#d9a05b'), 0, 0.22).rotation.x = Math.PI;
      add(new THREE.SphereGeometry(0.12, 18, 14), main, 0, 0.42);
      add(new THREE.SphereGeometry(0.1, 18, 14), std('#fff3e0'), 0, 0.55);
      add(new THREE.SphereGeometry(0.03, 10, 8), std('#e63946'), 0, 0.66);
      break;
    }
  }
  return g;
}

// ---------- the scene ----------
export function createScene(container, overlay, { onTileClick } = {}) {
  // Phones and small tablets get a lighter render so the city stays smooth.
  const light = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700 || (navigator.hardwareConcurrency || 8) <= 4;
  // Post-processing draws into its own multisampled target, so the screen buffer only needs antialiasing
  // when post-processing is off (Fast).
  const renderer = new THREE.WebGLRenderer({ antialias: (localStorage.getItem('cf_gfx') || '') === 'fast', powerPreference: 'high-performance' });
  if (location.hash === '#perf') window.__perf = { renderer, get scene() { return scene; }, get camera() { return camera; }, get composer() { return composer; }, walk: (...a) => walk(...a), get pawns() { return pawns; } };
  // phones: 1.25x is indistinguishable from 1.5x on 3x-density screens and 30% fewer pixels to shade
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, light ? 1.25 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Shadows are redrawn only when something moves (see the render loop), not 60 times a second.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);
  // Reflected light from a studio environment: metal and glass catch highlights instead of looking flat.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  // If the graphics context is lost (backgrounded tab, memory pressure), let it come back.
  renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
  renderer.domElement.addEventListener('webglcontextrestored', () => scene.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    mats.forEach((m) => { if (m.map) m.map.needsUpdate = true; m.needsUpdate = true; });
  }));

  const scene = new THREE.Scene();
  // Things that glow: street lamps, light pools, headlights, hotel windows. Their strength follows the time of day.
  const glowMats = [];
  const poolMats = [];
  let nightness = 0; // 0 = day, ~0.5 = sunset, 1 = night
  const glowMat = (color, base = 1) => { const m = new THREE.MeshStandardMaterial({ color: '#111111', emissive: color, emissiveIntensity: base, roughness: 0.4 }); m.userData.base = base; glowMats.push(m); return m; };
  // Reflections: only shiny things (metal, glass, water, wet road, polished pieces) sample the environment
  // map, one of the costliest steps of every pixel. Matte surfaces get the same soft ambient colour from
  // a light probe (nine numbers), which looks the same on rough materials at a fraction of the cost.
  const probe = new THREE.LightProbe();
  scene.add(probe);
  const envNow = { tex: envTex, intensity: 0.55 };
  const shinyMats = new Set();
  const isShiny = (m) => m.metalness > 0.25 || m.roughness < 0.55 || !!m.roughnessMap || m.transmission > 0 || m.clearcoat > 0;
  // shiny things already get their ambient light from the environment map: leave the probe out of them
  const probeLine = 'irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );';
  const noProbeChunk = THREE.ShaderChunk.lights_fragment_begin.replace(probeLine, '');
  function noProbe(sh) { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', noProbeChunk); }
  function classifyEnv(o) {
    if (o.userData.envChk || !o.material) return;
    o.userData.envChk = true;
    // Huge surfaces (lake, sand, grass, the board's slab) are drawn after everything standing on them, so
    // the parts hidden under the board, buildings and trees are skipped by the depth test instead of being
    // fully lit and then painted over.
    if (o.isMesh && !o.isInstancedMesh && o.renderOrder === 0 && !(Array.isArray(o.material) ? o.material : [o.material]).some((m) => m.transparent)) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const rad = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
      if (rad > 6) o.renderOrder = rad > 50 ? 2 : 1;
    }
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m.isMeshStandardMaterial || m.userData.envChk) continue;
      m.userData.envChk = true;
      if (m.envMap || !isShiny(m)) continue;
      m.envMap = envNow.tex; m.envMapIntensity = envNow.intensity; m.onBeforeCompile = noProbe; m.needsUpdate = true;
      shinyMats.add(m);
    }
  }
  function applyEnv() {
    probe.intensity = envNow.intensity;
    for (const m of shinyMats) { m.envMap = envNow.tex; m.envMapIntensity = envNow.intensity; }
  }
  // the ambient colour from a cube capture (async read-back, so it never stalls a frame)
  let probeBusy = false;
  function probeFrom(cubeTarget) {
    if (probeBusy) return; probeBusy = true;
    LightProbeGenerator.fromCubeRenderTarget(renderer, cubeTarget).then((p) => { probe.sh.copy(p.sh); }).catch(() => {}).finally(() => { probeBusy = false; });
  }
  {
    const rt = new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType });
    const room = new RoomEnvironment();
    new THREE.CubeCamera(0.1, 100, rt).update(renderer, room);
    LightProbeGenerator.fromCubeRenderTarget(renderer, rt).then((p) => { if (!probe.sh.coefficients[0].lengthSq()) probe.sh.copy(p.sh); rt.dispose(); }).catch(() => {});
  }
  scene.background = skyTexture();
  scene.fog = new THREE.Fog('#cdeeff', 30, 70);
  // near plane at 0.3 (the camera never gets closer than ~2): far better depth precision, so thin layers don't flicker
  const camera = new THREE.PerspectiveCamera(42, 1, 0.3, 300);
  camera.position.set(0, 14, 13);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.41;
  controls.minDistance = 3;
  controls.maxDistance = 34;
  controls.enablePan = false;

  const hemi = new THREE.HemisphereLight('#cfeaff', '#7a6a4f', 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1d6', 3.0);
  sun.position.set(8, 15, 7);
  sun.castShadow = true;
  const pcMax = !light; // PCs get the full treatment; phones a lighter one
  sun.shadow.mapSize.set(light ? 1024 : 4096, light ? 1024 : 4096);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 });
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  const m4 = new THREE.Matrix4();

  // ---------- sky: a real atmosphere by day and at sunset, stars at night ----------
  const sky = new Sky();
  sky.scale.setScalar(250);
  sky.material.uniforms.mieCoefficient.value = 0.005;
  sky.material.uniforms.mieDirectionalG.value = 0.85;
  // The atmosphere shader is costly per pixel and only changes with the time of day: draw it once into
  // a cube and show that as the background, instead of working it out again for every pixel every frame.
  const skyScene = new THREE.Scene();
  skyScene.add(sky);
  const skyRT = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
  const skyCam = new THREE.CubeCamera(0.5, 400, skyRT);
  skyCam.position.set(0, 2.4, 0);
  const starGeo = new THREE.BufferGeometry();
  const starPos = [];
  for (let k = 0; k < (light ? 500 : 1400); k++) {
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(Math.random() * 0.9 + 0.1);
    starPos.push(Math.sin(ph) * Math.cos(th) * 200, Math.cos(ph) * 200, Math.sin(ph) * Math.sin(th) * 200);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.7, sizeAttenuation: true, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);

  // ---------- land, lake and road ----------
  const seaMat = std('#2a7fa8', { roughness: 0.12, metalness: 0.2 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.55;
  scene.add(sea);
  const sand = new THREE.Mesh(new THREE.BoxGeometry(32, 0.3, 32), std('#e4d5b5', { roughness: 0.95, metalness: 0 }));
  sand.position.y = -0.55; sand.receiveShadow = true;
  scene.add(sand);
  const grass = new THREE.Mesh(new THREE.BoxGeometry(29, 0.3, 26), std('#5f9a45', { roughness: 0.95, metalness: 0 }));
  grass.position.set(-1.5, -0.45, -1.5); grass.receiveShadow = true;
  scene.add(grass);
  const ring = (inner, outer, y, mat) => {
    const shape = new THREE.Shape();
    shape.moveTo(-outer, -outer); shape.lineTo(outer, -outer); shape.lineTo(outer, outer); shape.lineTo(-outer, outer); shape.lineTo(-outer, -outer);
    const hole = new THREE.Path();
    hole.moveTo(-inner, -inner); hole.lineTo(-inner, inner); hole.lineTo(inner, inner); hole.lineTo(inner, -inner); hole.lineTo(-inner, -inner);
    shape.holes.push(hole);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), mat);
    m.position.y = y; m.receiveShadow = true;
    scene.add(m);
  };
  const walkMat = std('#e3ddd0', { roughness: 0.9, metalness: 0 });
  ring(5.08, 5.7, -0.276, walkMat); // tucks under the board's rounded edge: no hairline gap
  // Wet asphalt: a puddle map makes some patches mirror-smooth; on PCs a real planar reflection shows
  // the city, the trucks and their lights in the road.
  const puddles = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#b0b0b0'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 70; k++) {
      const x = Math.random() * W; const y = Math.random() * H; const r = 6 + Math.random() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(20,20,20,0.95)'); gr.addColorStop(1, 'rgba(20,20,20,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
  puddles.wrapS = puddles.wrapT = THREE.RepeatWrapping;
  puddles.repeat.set(4, 4);
  puddles.colorSpace = THREE.NoColorSpace;
  const roadMat = std('#2a2d35', { roughness: 1, roughnessMap: puddles, metalness: 0.15, envMapIntensity: 1.4 });
  Object.assign(roadMat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  Object.assign(walkMat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  ring(5.7, 7.0, -0.282, roadMat);
  // (A planar mirror on the road looked like glitchy water from the overhead camera: wet sheen comes from the
  // roughness puddles and the city lighting instead.)
  const roadMirror = null;
  ring(7.0, 7.5, -0.276, walkMat);
  const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.01, 0.05), std('#f6f0d8'), 80);
  let di = 0;
  for (let side = 0; side < 4; side++) for (let k = 0; k < 20; k++) {
    const t = -6.3 + k * 0.66;
    const [x, z, r] = [[t, 6.35, 0], [-6.35, t, Math.PI / 2], [t, -6.35, 0], [6.35, t, Math.PI / 2]][side];
    m4.makeRotationY(r).setPosition(x, -0.271, z);
    dash.setMatrixAt(di++, m4);
  }
  scene.add(dash);

  // Street lamps along the outer pavement: glowing bulbs (bloom) and warm pools of light on the road.
  const lampSpots = [];
  for (let side = 0; side < 4; side++) for (let k = 0; k < 7; k++) {
    const t = -6 + k * 2;
    lampSpots.push([[t, 7.22], [-7.22, t], [t, -7.22], [7.22, t]][side]);
  }
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.035, 0.9, 6); poleGeo.translate(0, 0.45, 0);
  const poles = new THREE.InstancedMesh(poleGeo, std('#3a3f4b', { metalness: 0.7, roughness: 0.35 }), lampSpots.length);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 10, 8), glowMat('#ffd9a0', 1), lampSpots.length);
  const poolMat = new THREE.MeshBasicMaterial({ color: '#ffb060', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    map: canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }) });
  poolMats.push(poolMat);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.05, 1.05).rotateX(-Math.PI / 2), poolMat, lampSpots.length);
  lampSpots.forEach(([x, z], k) => {
    const inward = new THREE.Vector3(-Math.sign(Math.abs(x) > Math.abs(z) ? x : 0), 0, -Math.sign(Math.abs(z) >= Math.abs(x) ? z : 0));
    m4.makeTranslation(x, -0.3, z); poles.setMatrixAt(k, m4);
    m4.makeTranslation(x + inward.x * 0.12, 0.6, z + inward.z * 0.12); bulbs.setMatrixAt(k, m4);
    m4.makeTranslation(x + inward.x * 0.7, -0.262, z + inward.z * 0.7); pools.setMatrixAt(k, m4);
  });
  poles.castShadow = true;
  scene.add(poles, bulbs, pools);

  const slab = new THREE.Mesh(new RoundedBoxGeometry(10.3, 0.34, 10.3, 3, 0.08), std('#f7f4ee', { roughness: 0.6, metalness: 0 }));
  slab.position.y = -0.17; slab.receiveShadow = true; slab.castShadow = true;
  scene.add(slab);
  // Hand-trowelled plaster (see textures/CREDITS.md) on the board's base and the tiles: a tactile, premium
  // surface instead of flat plastic. Loaded in the background; the board just looks smooth until it arrives.
  const plaster = { color: null, normal: null, mats: [] };
  const texLoader = new THREE.TextureLoader();
  const plasterTex = (file, srgb) => texLoader.load(`/tycoon/textures/${file}`, (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; applyPlaster(); });
  plaster.color = plasterTex('plaster-color.jpg', true);
  plaster.normal = plasterTex('plaster-normal.jpg', false);
  function plasterOn(mat, repeat, strength) { plaster.mats.push({ mat, repeat, strength }); applyPlaster(); }
  function applyPlaster() {
    if (!plaster.color.image || !plaster.normal.image) return;
    for (const p of plaster.mats) {
      if (p.done) continue;
      p.done = true;
      const c = plaster.color.clone(); c.repeat.set(p.repeat, p.repeat); c.needsUpdate = true;
      const n = plaster.normal.clone(); n.repeat.set(p.repeat, p.repeat); n.needsUpdate = true;
      if (p.strength.color) p.mat.map = c;
      p.mat.normalMap = n;
      p.mat.normalScale.set(p.strength.normal, p.strength.normal);
      p.mat.needsUpdate = true;
    }
    renderer.shadowMap.needsUpdate = true;
  }
  plasterOn(slab.material, 5, { color: true, normal: 0.8 });
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 7.0), new THREE.MeshStandardMaterial({ map: plazaTexture(renderer), roughness: 0.9 }));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.01; plaza.receiveShadow = true;
  Object.assign(plaza.material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  scene.add(plaza);

  // ---------- trees (instanced) ----------
  const palmSpots = [];
  for (let k = 0; k < 40; k++) {
    const t = -7 + (k % 10) * 1.55;
    palmSpots.push([[t, 7.9], [-7.9, t], [t, -7.9], [7.9, t]][Math.floor(k / 10)]);
  }
  [[-1.9, -1.9], [1.9, 1.9], [-1.95, 1.7], [1.7, -2.0], [0.2, -2.1], [-2.1, 0.1]].forEach((p) => palmSpots.push(p));
  for (let k = 0; k < 14; k++) palmSpots.push([rand(9, 14) * (Math.random() < 0.5 ? 1 : -1), rand(9, 14)]);
  // Maple and oak trees, with a few in autumn colours.
  const trunkGeo = new THREE.CylinderGeometry(0.05, 0.08, 0.7, 7);
  trunkGeo.translate(0, 0.35, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, std('#7a5230', { roughness: 0.9, metalness: 0 }), palmSpots.length);
  const crownGeo = new THREE.IcosahedronGeometry(0.42, 2);
  const leaves = new THREE.InstancedMesh(crownGeo, std('#ffffff', { roughness: 0.9, metalness: 0 }), palmSpots.length * 2);
  trunks.castShadow = true; leaves.castShadow = true;
  const leafColors = ['#4a7f36', '#568c3e', '#3f7232', '#5f9645', '#4a7f36', '#b8622c', '#a5502a', '#c9922f'];
  let li = 0;
  palmSpots.forEach(([x, z], k) => {
    const inside = Math.abs(x) < 3 && Math.abs(z) < 3;
    const y = inside ? 0.01 : -0.3;
    const sc = inside ? 0.6 : 0.9 + Math.random() * 0.4;
    m4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc));
    trunks.setMatrixAt(k, m4);
    const col = new THREE.Color(leafColors[Math.floor(Math.random() * leafColors.length)]);
    for (let f = 0; f < 2; f++) {
      const r = sc * (f ? 0.75 : 1);
      m4.compose(new THREE.Vector3(x + (f ? 0.18 : 0) * sc, y + (0.85 + f * 0.35) * sc, z + (f ? -0.1 : 0) * sc), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, k, 0)), new THREE.Vector3(r, r * 0.9, r));
      leaves.setMatrixAt(li, m4);
      leaves.setColorAt(li++, col);
    }
  });
  scene.add(trunks, leaves);

  // The CN Tower on the skyline
  const cn = new THREE.Group();
  const concrete = std('#d9d4cc', { roughness: 0.7, metalness: 0 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.6, 9, 12), concrete);
  shaft.position.y = 4.5;
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.6, 0.55, 20), concrete);
  pod.position.y = 6.6;
  const podGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.77, 0.77, 0.18, 20), std('#7fc8ff', { roughness: 0.1, metalness: 0.6, emissive: '#3a7bd5', emissiveIntensity: 0.2 }));
  podGlass.position.y = 6.75;
  const skyPod = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.3, 14), concrete);
  skyPod.position.y = 8.3;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 3.2, 8), std('#c8c2b8'));
  mast.position.y = 10.4;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), std('#ff3b3b', { emissive: '#ff2020', emissiveIntensity: 1.2 }));
  tip.position.y = 12.05;
  cn.add(shaft, pod, podGlass, skyPod, mast, tip);
  cn.traverse((m) => { m.castShadow = true; });
  cn.position.set(-5.5, -0.3, -11.5);
  scene.add(cn);

  // ---------- skyline (instanced) ----------
  const towerSpots = [];
  const dense = light ? 0.6 : 1;
  for (let k = 0; k < 70 * dense; k++) { const x = rand(-13.5, 6); towerSpots.push([x, rand(-13.5, -8.6), rand(1.2, x < -2 ? 7.5 : 5)]); }
  for (let k = 0; k < 40 * dense; k++) towerSpots.push([rand(-13.5, -8.6), rand(-8, 9), rand(0.8, 4.5)]);
  for (let k = 0; k < 22 * dense; k++) towerSpots.push([rand(-8, 3), rand(8.6, 10.5), rand(0.5, 1.2)]);
  const towerGeo = new THREE.BoxGeometry(1, 1, 1);
  towerGeo.translate(0, 0.5, 0);
  const towerMat = new THREE.MeshStandardMaterial({ map: windowsTexture(false), emissiveMap: windowsTexture(true), emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.4, metalness: 0.3 });
  const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerSpots.length);
  const palette = ['#ffffff', '#e8f1ff', '#ffe8d6', '#d9f2ff', '#fff2c7', '#f1e3ff'];
  towerSpots.forEach(([x, z, h], k) => {
    m4.compose(new THREE.Vector3(x, -0.3, z), new THREE.Quaternion(), new THREE.Vector3(rand(0.8, 1.5), h, rand(0.8, 1.5)));
    towers.setMatrixAt(k, m4);
    towers.setColorAt(k, new THREE.Color(palette[k % palette.length]));
  });
  scene.add(towers);

  // Finance Bro Edition: a financial district instead of the box towers: photo-textured glass towers along
  // the back and mid-rise blocks down the left side (see models/finance/CREDITS.md). Loaded on first use.
  const finCity = new THREE.Group();
  finCity.visible = false;
  scene.add(finCity);
  let finCityLoading = false;
  // each mesh (towers) or each "Building_NN" group (blocks) becomes a prototype standing on y = 0
  function prototypes(root, groupBy) {
    root.updateMatrixWorld(true);
    const meshes = [];
    root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    // parts whose boxes touch belong to the same building
    const boxes = meshes.map((m) => new THREE.Box3().setFromObject(m).expandByScalar(groupBy ? 0.02 : 0));
    const parent = meshes.map((_, k) => k);
    const find = (k) => (parent[k] === k ? k : (parent[k] = find(parent[k])));
    if (groupBy) for (let a2 = 0; a2 < meshes.length; a2++) for (let b2 = a2 + 1; b2 < meshes.length; b2++) if (boxes[a2].intersectsBox(boxes[b2])) parent[find(a2)] = find(b2);
    const groups = new Map();
    meshes.forEach((m, k) => { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); });
    return [...groups.values()].map((meshes) => {
      const g = new THREE.Group();
      for (const m of meshes) { const c = new THREE.Mesh(m.geometry.clone().applyMatrix4(m.matrixWorld), m.material); c.castShadow = true; c.receiveShadow = true; g.add(c); }
      const bb = new THREE.Box3().setFromObject(g);
      const size = bb.getSize(new THREE.Vector3());
      const c = bb.getCenter(new THREE.Vector3());
      g.children.forEach((m) => m.geometry.translate(-c.x, -bb.min.y, -c.z));
      return { g, h: size.y, w: Math.max(size.x, size.z) };
    }).filter((p) => p.h > 0 && p.w > 0);
  }
  function loadFinCity() {
    if (finCityLoading) return;
    finCityLoading = true;
    const loader = new GLTFLoader();
    loader.load('/tycoon/models/finance/towers.glb', (gl) => {
      const protos = prototypes(gl.scene).sort((a, b) => b.h - a.h);
      const spots = towerSpots.filter(([, z]) => z < -8.5).sort((a, b) => b[2] - a[2]).slice(0, light ? 18 : 30);
      spots.forEach(([x, z, h], k) => {
        const p = protos[k % protos.length];
        const sc = Math.min((h * 1.3) / p.h, 1.7 / p.w);
        const b = p.g.clone();
        b.scale.setScalar(sc);
        b.position.set(x, -0.3, z);
        b.rotation.y = (k % 4) * (Math.PI / 2);
        finCity.add(b);
      });
      renderer.shadowMap.needsUpdate = true;
    });
    loader.load('/tycoon/models/finance/blocks.glb', (gl) => {
      const protos = prototypes(gl.scene, true).filter((p) => p.h > p.w * 0.3).sort((a, b) => b.w - a.w);
      const n = light ? 7 : 11;
      for (let k = 0; k < n; k++) {
        const p = protos[k % protos.length];
        const sc = 1.9 / p.w;
        const b = p.g.clone();
        b.scale.setScalar(sc);
        b.position.set(-10.2 - (k % 2) * 1.9, -0.3, -7.5 + k * (16.5 / n));
        b.rotation.y = Math.PI / 2;
        finCity.add(b);
      }
      renderer.shadowMap.needsUpdate = true;
    });
  }

  // Lighthouse on the beach
  const lighthouse = new THREE.Group();
  for (let k = 0; k < 5; k++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.36 - k * 0.04, 0.4 - k * 0.04, 0.7, 20), std(k % 2 ? '#ffffff' : '#ef233c'));
    seg.position.y = 0.35 + k * 0.7; seg.castShadow = true;
    lighthouse.add(seg);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), std('#fff7c2', { emissive: '#ffd84d', emissiveIntensity: 1.5 }));
  lamp.position.y = 3.75;
  lighthouse.add(lamp);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(0.5, 6, 20, 1, true), new THREE.MeshBasicMaterial({ color: '#fff3b0', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
  beam.geometry.translate(0, -3, 0); beam.rotation.z = Math.PI / 2;
  const beamPivot = new THREE.Group(); beamPivot.position.y = 3.75; beamPivot.add(beam);
  lighthouse.add(beamPivot);
  lighthouse.position.set(12.5, -0.4, 12.5);
  scene.add(lighthouse);

  // Beach umbrellas, boats and clouds
  for (let k = 0; k < 8; k++) {
    const u = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6), std('#ffffff'));
    pole.position.y = 0.3;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.2, 10), std(['#ff5a5f', '#ffd23f', '#3fc5f0', '#06d6a0'][k % 4]));
    top.position.y = 0.62;
    u.add(pole, top);
    u.position.set(rand(9.5, 14.5), -0.4, rand(-6, 14));
    u.traverse((m) => { m.castShadow = true; });
    scene.add(u);
  }
  const boats = [];
  for (let k = 0; k < 5; k++) {
    const b = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.35), std('#ffffff'));
    const sail = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 3), std(['#ff5a5f', '#ffd23f', '#3fc5f0'][k % 3]));
    sail.position.set(0, 0.55, 0); sail.scale.z = 0.2;
    b.add(hull, sail);
    b.position.set(k % 2 ? rand(18, 30) : rand(-30, -20), -0.5, rand(-20, 22));
    b.userData.phase = Math.random() * 6;
    scene.add(b);
    boats.push(b);
  }
  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.92 });
  for (let k = 0; k < 7; k++) {
    const c = new THREE.Group();
    for (let b = 0; b < 5; b++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(rand(0.8, 1.5), 12, 10), cloudMat);
      puff.position.set(b * 0.9 - 1.8, rand(-0.2, 0.4), rand(-0.4, 0.4));
      c.add(puff);
    }
    c.position.set(rand(-35, 35), rand(11, 16), rand(-35, -10));
    c.userData.speed = rand(0.15, 0.35);
    scene.add(c);
    clouds.push(c);
  }

  // Ferris wheel and fountain in the central plaza
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 10, 48), std('#ffffff', { metalness: 0.5 })));
  const cabins = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.85, 0.02), std('#dfe6f2', { metalness: 0.5 }));
    spoke.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0); spoke.rotation.z = a - Math.PI / 2;
    wheel.add(spoke);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.13), std(['#ff5a5f', '#ffd23f', '#3fc5f0', '#06d6a0', '#ff4fa3'][k % 5]));
    cab.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0);
    wheel.add(cab);
    cabins.push(cab);
  }
  const wheelBase = new THREE.Group();
  for (const s of [-1, 1]) for (const z of [-0.12, 0.12]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.25), std('#dfe6f2', { metalness: 0.5 }));
    leg.position.set(s * 0.35, 0.6, z); leg.rotation.z = s * 0.28;
    wheelBase.add(leg);
  }
  wheel.position.y = 1.2;
  wheelBase.add(wheel);
  wheelBase.position.set(1.25, 0, -1.25);
  wheelBase.rotation.y = Math.PI / 4;
  wheelBase.traverse((m) => { m.castShadow = true; });
  scene.add(wheelBase);
  const fountain = new THREE.Group();
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.12, 28), std('#f3ede1'));
  basin.position.y = 0.06;
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.02, 28), std('#4fd1ff', { roughness: 0.05, metalness: 0.2 }));
  water.position.y = 0.12;
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.5, 12), std('#f3ede1'));
  pillar.position.y = 0.35;
  const spray = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#bff0ff', transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
  spray.position.y = 0.72; spray.rotation.x = Math.PI;
  fountain.add(basin, water, pillar, spray);
  fountain.position.set(-1.25, 0, -1.25);
  fountain.traverse((m) => { m.castShadow = true; m.receiveShadow = true; });
  scene.add(fountain);

  // Cars driving around the ring road
  const cars = [];
  const carColors = ['#ff5a5f', '#ffd23f', '#3fc5f0', '#06d6a0', '#ffffff', '#ff9f1c', '#8f6bff', '#222831'];
  for (let k = 0; k < 10; k++) {
    const c = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.14, 0.24, 2, 0.04), std(carColors[k % carColors.length], { metalness: 0.5, roughness: 0.3 }));
    body.position.y = 0.1;
    const cabin = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.12, 0.2, 2, 0.04), std('#bfe8ff', { metalness: 0.3, roughness: 0.1 }));
    cabin.position.set(-0.02, 0.21, 0);
    c.add(body, cabin);
    for (const [x, z] of [[0.15, 0.12], [-0.15, 0.12], [0.15, -0.12], [-0.15, -0.12]]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), std('#1a1a1a'));
      wh.rotation.x = Math.PI / 2; wh.position.set(x, 0.05, z);
      c.add(wh);
    }
    c.traverse((m) => { m.castShadow = true; });
    const lane = k % 2;
    c.userData = { u: (k / 10) * 4 + Math.random() * 0.2, speed: rand(0.035, 0.055) * (lane ? -1 : 1), R: lane ? 6.65 : 6.05 };
    scene.add(c);
    cars.push(c);
  }
  // Finance Bro Edition: suits with briefcases walk the sidewalks instead of cars on the road. The model is
  // a static scan split into body, legs and briefcase arm (see models/pieces/CREDITS.md), so the walk is
  // done here: legs and arm swing from the hip and elbow, with a little bob.
  const walkers = [];
  let walkersOn = false;
  let broScene = null;
  const broMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 });
  new GLTFLoader().load('/tycoon/models/pieces/financebro.glb', (gl) => { broScene = gl.scene; if (walkersOn) spawnWalkers(); });
  function spawnWalkers() {
    if (walkers.length || !broScene) return;
    for (let k = 0; k < 14; k++) {
      const w = broScene.clone(true);
      w.traverse((o) => { if (o.isMesh) { o.material = broMat; o.castShadow = true; o.userData.sharedGeo = true; } });
      const dir = (k >> 1) % 2 ? -1 : 1;
      w.userData = { u: (k / 14) * 4 + Math.random() * 0.12, speed: rand(0.0042, 0.0062) * dir, R: k % 2 ? 5.42 : 7.25, phase: Math.random() * 6,
        legL: w.getObjectByName('legL'), legR: w.getObjectByName('legR'), bag: w.getObjectByName('bag') };
      w.scale.setScalar(rand(0.29, 0.33));
      w.visible = walkersOn && !(popMeshes.size && w.userData.R < 6);
      scene.add(w);
      walkers.push(w);
    }
    renderer.shadowMap.needsUpdate = true;
  }
  function squareRoute(R, u) {
    const t = ((u % 4) + 4) % 4;
    const side = Math.floor(t);
    const p = -R + (t - side) * 2 * R;
    return [[p, R, 0], [R, -p, Math.PI / 2], [-p, -R, Math.PI], [-R, p, -Math.PI / 2]][side];
  }

  // ---------- animation engine ----------
  const anims = [];
  const animate = (duration, update, ease = easeInOut) => new Promise((res) => anims.push({ start: performance.now(), duration, update, ease, res }));

  // ---------- tiles & building lots ----------
  const tiles = [];
  const tileTops = [];
  let board = null;
  const saleSigns = {};
  const saleSign = (color) => saleSigns[color] || (saleSigns[color] = new THREE.MeshStandardMaterial({ map: canvasTex(192, 96, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 192, 96); g.fillStyle = color; g.fillRect(0, 0, 192, 18);
    g.fillStyle = '#1f2440'; g.font = `700 34px ${FONT}`; g.textAlign = 'center'; g.fillText('FOR SALE', 96, 64);
  }) }));
  const lotMat = std('#e9e4d8', { roughness: 0.9, metalness: 0 });
  function build(b) {
    if (board) return;
    board = b;
    b.forEach((sp, i) => {
      const info = tileInfo(i);
      const group = new THREE.Group();
      group.position.set(info.x, TILE_H / 2, info.z);
      group.rotation.y = info.rot;
      const base = new THREE.Mesh(new RoundedBoxGeometry(info.w - 0.04, TILE_H, info.d - 0.04, 2, 0.03), std('#ffffff', { roughness: 0.5, metalness: 0 }));
      base.castShadow = true; base.receiveShadow = true;
      const topMat = new THREE.MeshStandardMaterial({ map: tileTexture(sp, info, renderer), roughness: 0.55 });
      plasterOn(topMat, 0.7, { normal: 0.35 });
      plasterOn(base.material, 1, { color: true, normal: 0.5 });
      const top = new THREE.Mesh(new THREE.PlaneGeometry(info.w - 0.07, info.d - 0.07).rotateX(-Math.PI / 2), topMat);
      top.position.y = TILE_H / 2 + 0.002;
      top.receiveShadow = true;
      top.userData.index = i;
      group.add(base, top);
      let lot = null;
      let sign = null;
      if (!info.corner) {
        lot = new THREE.Group();
        const pad = new THREE.Mesh(new THREE.BoxGeometry(info.w * 0.92, 0.03, 0.92), lotMat);
        pad.position.y = 0.015; pad.receiveShadow = true;
        lot.add(pad);
        lot.position.set(0, -TILE_H / 2, -(info.d / 2 + 0.55));
        group.add(lot);
        if (sp.type === 'prop') {
          const border = new THREE.Mesh(new THREE.BoxGeometry(info.w * 0.92, 0.035, 0.06), std(sp.color));
          border.position.set(0, 0.02, 0.43);
          lot.add(border);
          sign = new THREE.Group();
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32), std('#ffffff'));
          post.position.y = 0.16;
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.02), saleSign(sp.color));
          plate.position.y = 0.32;
          sign.add(post, plate);
          sign.position.set(0, 0, 0.1);
          sign.rotation.y = Math.PI;
          sign.traverse((m) => { m.castShadow = true; });
          lot.add(sign);
        } else {
          const deco = new THREE.Group();
          if (sp.type === 'transit') {
            const roof = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.4), std('#3fc5f0'));
            roof.position.y = 0.32;
            for (const x of [-0.25, 0.25]) { const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3), std('#ffffff')); p2.position.set(x, 0.16, 0); deco.add(p2); }
            deco.add(roof);
          } else if (sp.type === 'utility') {
            for (let k2 = 0; k2 < 3; k2++) { const panel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.3), std('#264a8c', { metalness: 0.6, roughness: 0.2 })); panel.position.set(-0.25 + k2 * 0.25, 0.08, 0); panel.rotation.x = -0.4; deco.add(panel); }
          } else if (sp.type === 'card') {
            const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), std('#ff4fa3'));
            box.position.y = 0.12;
            const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.04, 0.235), std('#ffd23f'));
            ribbon.position.y = 0.16;
            deco.add(box, ribbon);
          } else {
            const kiosk = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.25), std('#ffd23f'));
            kiosk.position.y = 0.11;
            deco.add(kiosk);
          }
          deco.traverse((m) => { m.castShadow = true; });
          lot.add(deco);
        }
      }
      scene.add(group);
      tiles.push({ group, top, topMat, info, sp, lot, sign, flag: null, houses: [], strip: null, ownerKey: null });
      tileTops.push(top);
    });
  }

  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0, depthWrite: false }));
  glow.renderOrder = 5;
  scene.add(glow);
  function flash(i, color = '#ffe066') {
    const t = tiles[i];
    if (!t) return;
    glow.material.color.set(color);
    glow.position.set(t.info.x, TILE_H + 0.02, t.info.z);
    glow.rotation.y = t.info.rot;
    glow.scale.set(t.info.w, 1, t.info.d);
    animate(1500, (e, raw) => { glow.material.opacity = 0.6 * Math.sin(raw * Math.PI) * (0.7 + 0.3 * Math.sin(raw * Math.PI * 6)); }, (x) => x);
  }

  // ---------- buildings, flags & ownership ----------
  const pastel = ['#ffffff', '#fff1d6', '#ffe0e9', '#dff6ff', '#e8ffe0'];
  function makeTownhouse(roofColor, k) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), std(pastel[k % pastel.length], { roughness: 0.6 }));
    body.position.y = 0.15;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.18, 4), std(roofColor, { roughness: 0.5 }));
    roof.position.y = 0.39; roof.rotation.y = Math.PI / 4;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.13), std('#7a4b2a'));
    door.position.set(0, 0.065, 0.151);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.07), std('#7fd3ff', { emissive: '#2a6b9a', emissiveIntensity: 0.3 }));
    win.position.set(0, 0.21, 0.151);
    g.add(body, roof, door, win);
    g.traverse((m) => { m.castShadow = true; m.receiveShadow = true; });
    return g;
  }
  function makeHotel(roofColor) {
    const g = new THREE.Group();
    const tex = windowsTexture();
    tex.repeat.set(1, 2);
    const lit = windowsTexture(true); lit.repeat.set(1, 2);
    const bodyMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: lit, emissive: '#ffffff', emissiveIntensity: nightness * 1.4, roughness: 0.25, metalness: 0.4 });
    bodyMat.userData.windows = true;
    bodyMat.emissiveIntensity = nightness * 1.1;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.3, 0.62), bodyMat);
    body.position.y = 0.65;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.68), std(roofColor, { emissive: roofColor, emissiveIntensity: 0.3 }));
    crown.position.y = 1.35;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.35, 8), GOLD());
    spire.position.y = 1.57;
    const pool = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.2), std('#4fd1ff', { roughness: 0.05 }));
    pool.position.set(0, 1.41, 0.1);
    g.add(body, crown, spire, pool);
    g.traverse((m) => { m.castShadow = true; m.receiveShadow = true; });
    return g;
  }
  function setBuildings(i, n, color) {
    const t = tiles[i];
    if (!t.lot) return;
    const key = `${n}|${color}`;
    if (t.bkey === key) return;
    const grew = (t.bcount || 0) < n;
    t.bkey = key;
    t.bcount = n;
    t.houses.forEach((h) => { t.lot.remove(h); disposeTree(h); });
    t.houses = [];
    if (!n) return;
    const pieces = n === 5 ? [makeHotel(color)] : Array.from({ length: n }, (_, k) => (houseModels ? makeModelHouse(k, i) : makeTownhouse(color, k)));
    const spots = n === 5 ? [[0, 0]] : [[-0.2, -0.12], [0.2, -0.12], [-0.2, 0.22], [0.2, 0.22]];
    pieces.forEach((h, k) => {
      h.position.set(spots[k][0] * t.info.w, 0.03, spots[k][1]);
      t.lot.add(h);
      t.houses.push(h);
      if (grew && (k === pieces.length - 1 || n === 5)) {
        h.scale.set(1, 0.01, 1);
        animate(700, (e) => h.scale.set(1, Math.max(0.01, e), 1), easeOutBack);
      }
    });
    if (grew) flash(i, '#7dffb3');
  }
  // Ownership: the tile takes on the owner's colour, a name plate with their piece and name
  // covers the price, and their flag flies on the lot.
  const plateTex = {};
  function plateTexture(o, mortgaged) {
    const key = `${o.name}|${o.color}|${o.emoji}|${mortgaged ? 1 : 0}`;
    if (plateTex[key]) return plateTex[key];
    plateTex[key] = canvasTex(320, 128, (g, W, H) => {
      g.fillStyle = mortgaged ? '#8a8f9c' : o.color;
      g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, 0, W, 10);
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(58, H / 2, 42, 0, Math.PI * 2); g.fill();
      g.font = `56px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(o.emoji, 58, H / 2 + 4);
      g.textAlign = 'left';
      const name = o.name.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '').toUpperCase();
      let size = 44;
      g.font = `700 ${size}px ${FONT}`;
      while (g.measureText(name).width > W - 122 && size > 22) { size -= 2; g.font = `700 ${size}px ${FONT}`; }
      g.fillStyle = '#ffffff';
      g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowOffsetY = 3;
      g.fillText(name, 112, mortgaged ? H / 2 - 14 : H / 2 + 3);
      if (mortgaged) { g.shadowOffsetY = 0; g.font = `700 22px ${FONT}`; g.fillText('MORTGAGED', 112, H / 2 + 26); }
    }, renderer);
    return plateTex[key];
  }
  const TINT_BASE = new THREE.Color('#ffffff');
  function setOwner(i, o, mortgaged) {
    const t = tiles[i];
    const key = o ? `${o.id}|${o.name}|${o.color}|${mortgaged ? 1 : 0}` : null;
    if (key === t.ownerKey) return;
    const isNew = o && (!t.ownerKey || t.ownerKey.split('|')[0] !== o.id);
    t.ownerKey = key;
    if (t.strip) { t.group.remove(t.strip); disposeTree(t.strip, true); t.strip = null; }
    if (t.flag) { t.lot.remove(t.flag); disposeTree(t.flag); t.flag = null; }
    if (!o) {
      if (t.sign) t.sign.visible = true;
      t.topMat.color.set('#ffffff');
      return;
    }
    // name plate over the price
    const pw = t.info.w - 0.12;
    const pd = Math.min(0.42, t.info.d * 0.27);
    const plate = new THREE.Group();
    const slab = new THREE.Mesh(new RoundedBoxGeometry(pw, 0.05, pd, 2, 0.02), std(mortgaged ? '#8a8f9c' : o.color, { roughness: 0.4 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.03, pd - 0.03).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: plateTexture(o, mortgaged), roughness: 0.45 }));
    face.position.y = 0.026;
    slab.castShadow = true;
    plate.add(slab, face);
    plate.position.set(0, TILE_H / 2 + 0.03, t.info.d / 2 - 0.05 - pd / 2);
    t.group.add(plate);
    t.strip = plate;
    // the whole tile tinted in the owner's colour
    t.topMat.color.copy(TINT_BASE).lerp(new THREE.Color(mortgaged ? '#9a9a9a' : o.color), mortgaged ? 0.55 : 0.32);
    // flag on the lot
    if (t.lot) {
      if (t.sign) t.sign.visible = false;
      const flag = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.85), std('#ffffff', { metalness: 0.6 }));
      pole.position.y = 0.425;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.22), std(mortgaged ? '#888888' : o.color, { side: THREE.DoubleSide }));
      cloth.geometry.translate(0.18, 0, 0);
      cloth.position.set(0, 0.72, 0);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), std('#ffd23f', { metalness: 0.5 }));
      knob.position.y = 0.86;
      flag.add(pole, cloth, knob);
      flag.position.set(t.info.w * 0.36, 0.03, 0.32);
      flag.traverse((m) => { m.castShadow = true; });
      flag.userData.cloth = cloth;
      t.lot.add(flag);
      t.flag = flag;
    }
    if (isNew) {
      plate.scale.setScalar(0.01);
      animate(550, (e) => plate.scale.setScalar(Math.max(0.01, e)), easeOutBack);
      if (t.flag) { t.flag.scale.setScalar(0.01); animate(650, (e) => t.flag && t.flag.scale.setScalar(Math.max(0.01, e)), easeOutBack); }
      flash(i, o.color);
    }
  }

  // ---------- pawns ----------
  const pawns = new Map();
  function makePawn(kind, color, label, isMe) {
    const g = new THREE.Group();
    const token = makeToken(kind, color);
    g.add(token);
    const lbl = labelSprite(isMe ? `${label} (you)` : label, color, isMe);
    lbl.position.y = 0.95;
    g.add(lbl);
    let ringMesh = null;
    if (isMe) {
      ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.29, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }));
      ringMesh.position.y = 0.012;
      g.add(ringMesh);
    }
    scene.add(g);
    return { group: g, token, ring: ringMesh, kind, label: lbl };
  }
  // Pieces stand on the outer half of a tile so the street name stays readable.
  const OUT = [[0, 1], [-1, 0], [0, -1], [1, 0]];
  // Where piece number `slot` of `count` stands on space i. Pieces are ~0.47 across, so a crowd is laid
  // out on a grid on the outer half of the space (route tablets use the inner half) and shrunk to fit:
  // pieces never intersect each other or the tablets.
  const slotScale = (count) => (count >= 5 ? 0.68 : count >= 3 ? 0.8 : 1);
  function slotPos(i, slot, count) {
    const t = tileInfo(i);
    if (t.popup) {
      const [px, pz] = OUT[t.side];
      const lat = count <= 1 ? 0 : (slot - (count - 1) / 2) * Math.min(0.2, 0.7 / count);
      return new THREE.Vector3(t.x - pz * lat, TILE_H, t.z + px * lat);
    }
    const [ox, oz] = OUT[t.side];
    const [tx, tz] = [-oz, ox];
    const at = (lat, rad) => new THREE.Vector3(t.x + tx * lat + ox * rad, TILE_H, t.z + tz * lat + oz * rad);
    if (t.corner) {
      if (count <= 1) return at(0, 0);
      const r = count >= 5 ? 0.46 : 0.4;
      const ang = (slot / count) * Math.PI * 2 + Math.PI / 4;
      return at(Math.cos(ang) * r, Math.sin(ang) * r);
    }
    if (count <= 1) return at(0, 0.36);
    if (count === 2) return at(slot ? 0.25 : -0.25, 0.36);
    if (count <= 4) return at(slot % 2 ? 0.24 : -0.24, slot < 2 ? 0.5 : 0.12);
    const col = slot % 3;
    return at((col - 1) * 0.32, slot < 3 ? 0.52 : 0.14);
  }
  function fadeTag(pw, on) {
    const mat = pw.label.material;
    if (pw.tagOn === on) return;
    pw.tagOn = on;
    if (on) pw.label.visible = true;
    const from = mat.opacity;
    animate(260, (e) => { mat.opacity = from + ((on ? 1 : 0) - from) * e; }).then(() => { if (!pw.tagOn) pw.label.visible = false; });
  }
  function layoutPawns(players) {
    const byTile = {};
    players.forEach((p) => { if (!p.bankrupt) (byTile[p.pos] = byTile[p.pos] || []).push(p.id); });
    for (const p of players) {
      const pw = pawns.get(p.id);
      if (!pw) continue;
      pw.group.visible = !p.bankrupt;
      if (pw.busy || p.bankrupt) continue;
      const list = byTile[p.pos];
      const target = slotPos(p.pos, list.indexOf(p.id), list.length);
      // pieces sharing a space: the visible tags stack with room to breathe; a tag fades in or out
      if (pw.label) {
        const shown = list.filter((id) => { const q = pawns.get(id); return q && q.showTag; });
        const k = Math.max(0, shown.indexOf(p.id));
        pw.label.position.y = (0.95 + k * 0.3) / (pw.group.scale.x || 1);
        fadeTag(pw, !!pw.showTag);
      }
      pw.pos = p.pos;
      const from = pw.group.position.clone();
      const fromS = pw.group.scale.x;
      const toS = slotScale(list.length);
      if (from.distanceTo(target) > 0.01 || Math.abs(fromS - toS) > 0.01) animate(320, (e) => { pw.group.position.lerpVectors(from, target, e); pw.group.scale.setScalar(fromS + (toS - fromS) * e); }, easeInOutSine);
      pw.group.rotation.y = tileInfo(p.pos).rot;
    }
  }
  // ---------- the living board ----------
  const popMeshes = new Map(); // id -> { group, band, bandMat }
  const closedMeshes = new Map(); // id -> { mesh, mat }
  let boardKey = '';
  function popTexture(p) {
    return canvasTex(344, 240, (g, W, H) => {
      g.fillStyle = '#fbf7ee'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#ffb648'; g.fillRect(0, 0, W, 34);
      g.fillStyle = '#1f2440'; g.textAlign = 'center';
      g.font = '800 22px Montserrat, sans-serif'; g.fillText('POP-UP', W / 2, 25);
      g.font = '64px serif'; g.fillText(p.icon || '🎪', W / 2, 118);
      g.font = '800 30px Montserrat, sans-serif';
      const words = p.name.toUpperCase().split(' '); const mid = Math.ceil(words.length / 2);
      g.fillText(words.slice(0, mid).join(' '), W / 2, 170); if (words.length > 1) g.fillText(words.slice(mid).join(' '), W / 2, 205);
      g.font = '700 24px Montserrat, sans-serif'; g.fillStyle = '#5a6380'; g.fillText(`$${p.price}`, W / 2, 234);
    }, renderer);
  }
  const closedTex = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = '#6b4f36'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? '#7a5b3f' : '#5e4530'; g.fillRect(0, k * 43, W, 40); }
    g.save(); g.translate(W / 2, H / 2); g.rotate(-0.35);
    g.fillStyle = '#f2e6c8'; g.fillRect(-118, -26, 236, 52);
    g.fillStyle = '#b3261e'; g.font = '900 38px Montserrat, sans-serif'; g.textAlign = 'center'; g.fillText('CLOSED', 0, 14);
    g.restore();
  }, renderer);
  function setBoard(v) {
    const ring = v.ring || null;
    const pops = v.popups || [];
    const closed = v.closed || [];
    pops.forEach((p) => { POP_HOST[p.id] = p.host; });
    const key = JSON.stringify([ring && ring.length, pops.map((p) => [p.id, p.owner, p.price]), closed]);
    RING = ring;
    if (key === boardKey) return;
    boardKey = key;
    const owners = Object.fromEntries(v.players.map((q) => [q.id, q.color]));
    // pop-ups rise out of the pavement, and sink back when the boom ends
    for (const [id, m] of popMeshes) if (!pops.some((p) => p.id === id)) {
      popMeshes.delete(id);
      animate(500, (e) => { m.group.scale.set(1, Math.max(0.01, 1 - e), 1); }, easeInOutSine).then(() => { scene.remove(m.group); disposeTree(m.group); renderer.shadowMap.needsUpdate = true; });
    }
    pops.forEach((p) => {
      let m = popMeshes.get(p.id);
      if (!m) {
        const t = tileInfo(p.id);
        const group = new THREE.Group();
        const h = TILE_H + 0.28;
        group.position.set(t.x, -0.28, t.z); group.rotation.y = t.rot;
        const base = new THREE.Mesh(new RoundedBoxGeometry(t.w, h, t.d, 2, 0.03), std('#ffffff', { roughness: 0.5, metalness: 0 }));
        base.position.y = h / 2; base.castShadow = true; base.receiveShadow = true;
        const top = new THREE.Mesh(new THREE.PlaneGeometry(t.w - 0.06, t.d - 0.06).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: popTexture(p), roughness: 0.55 }));
        top.position.y = h + 0.002;
        const bandMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 });
        const band = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.02, 0.05, 0.05), bandMat);
        band.position.set(0, h - 0.02, t.d / 2 - 0.02);
        group.add(base, top, band);
        group.scale.set(1, 0.01, 1);
        scene.add(group);
        m = { group, band, bandMat };
        popMeshes.set(p.id, m);
        animate(650, (e) => group.scale.set(1, Math.max(0.01, e), 1), easeOutBack).then(() => { renderer.shadowMap.needsUpdate = true; });
      }
      m.bandMat.color.set(p.owner ? owners[p.owner] || '#888' : '#ffffff');
      m.band.visible = !!p.owner;
    });
    // spaces that close in a recession get boarded up
    for (const [id, c] of closedMeshes) if (!closed.includes(id)) { closedMeshes.delete(id); animate(400, (e) => { c.mat.opacity = 1 - e; }).then(() => { scene.remove(c.mesh); c.mesh.geometry.dispose(); c.mat.dispose(); }); }
    closed.forEach((id) => {
      if (closedMeshes.has(id)) return;
      const t = tileInfo(id);
      const mat = new THREE.MeshStandardMaterial({ map: closedTex, roughness: 0.8, transparent: true, opacity: 0 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.08, 0.03, t.d - 0.08), mat);
      mesh.position.set(t.x, TILE_H + 0.02, t.z); mesh.rotation.y = t.rot;
      scene.add(mesh);
      closedMeshes.set(id, { mesh, mat });
      animate(400, (e) => { mat.opacity = e; });
    });
    // the walkers on the inner pavement step aside for the stalls
    walkers.forEach((w) => { if (w.userData.R < 6) w.visible = walkersOn && !pops.length; });
    renderer.shadowMap.needsUpdate = true;
  }
  function syncPawns(players, meId, nameOf, kindFor) {
    players.forEach((p, idx) => {
      if (pawns.has(p.id)) return;
      const pw = makePawn(kindFor(p.id, idx), p.color, nameOf(p.id), p.id === meId);
      const t = tileInfo(p.pos);
      pw.group.position.set(t.x, TILE_H, t.z);
      pw.pos = p.pos;
      pawns.set(p.id, pw);
    });
    for (const [id, pw] of pawns) if (!players.some((p) => p.id === id)) { scene.remove(pw.group); disposeTree(pw.group); pawns.delete(id); }
  }

  // ---------- camera ----------
  let camMode = localStorage.getItem('cf_cam') || 'follow'; // follow | free | top
  let goal = null;
  let idleSpin = false;
  const overviewPose = () => {
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const portrait = camera.aspect < 0.9;
    // On a tall phone screen, fit the board edge-to-edge and look down more steeply so it fills the space.
    const dist = portrait ? Math.max(11, 5.25 / Math.tan(hHalf)) : Math.max(15, 6.4 / Math.tan(hHalf), 7.4 / Math.tan(vHalf));
    const elev = THREE.MathUtils.degToRad(portrait ? 70 : 46);
    return { pos: new THREE.Vector3(0, dist * Math.sin(elev), dist * Math.cos(elev)), target: new THREE.Vector3(0, 0, portrait ? 1.3 : 0.2) };
  };
  // Street-level, cinematic angle from just outside the tile.
  // the direction pieces travel along a space's side of the board (corners look along the next side)
  function forwardAt(i) {
    const t = tileInfo(i < 32 && i % 8 === 0 ? (i + 1) % 32 : i);
    const [ox, oz] = OUT[t.side];
    return new THREE.Vector3(-oz, 0, ox);
  }
  function tilePose(i) {
    const t = tileInfo(i);
    const nt = t.corner ? tileInfo(nxt(i, 1)) : t;
    const out = new THREE.Vector3(...[[0, 0, 1], [-1, 0, 0], [0, 0, -1], [1, 0, 0]][nt.side]);
    const portrait = camera.aspect < 0.9;
    // Behind and outside the piece, looking down the row ahead (the spaces you're about to land on),
    // not square-on from the side.
    const back = portrait ? 4.6 : 3.3;
    const lead = portrait ? 0.25 : 0.4;
    const fwd = forwardAt(i);
    const behind = portrait ? 1.3 : 2.0;
    const ahead = portrait ? 1.2 : 1.6;
    return {
      pos: new THREE.Vector3(t.x + out.x * back - fwd.x * behind, portrait ? 6.2 : 3.1, t.z + out.z * back - fwd.z * behind),
      target: new THREE.Vector3(t.x + out.x * lead + fwd.x * ahead, 0.3, t.z + out.z * lead + fwd.z * ahead),
    };
  }
  const topPose = () => {
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const dist = Math.max(6.0 / Math.tan(hHalf), 6.0 / Math.tan(vHalf));
    return { pos: new THREE.Vector3(0, dist, 0.01), target: new THREE.Vector3(0, 0, 0) };
  };
  controls.addEventListener('start', () => { goal = null; idleSpin = false; camVel.reset(); });
  // ---------- camera motion: critically damped springs, orbiting around what it looks at ----------
  // Each move eases in and out; a new destination mid-move bends the path (velocity carries over) instead
  // of jolting; and the camera travels around its subject (angle, height, distance) rather than cutting
  // through the scene in a straight line.
  const camVel = { t: new THREE.Vector3(), r: 0, th: 0, ph: 0, reset() { this.t.set(0, 0, 0); this.r = 0; this.th = 0; this.ph = 0; } };
  const sphA = new THREE.Spherical();
  const sphB = new THREE.Spherical();
  const offA = new THREE.Vector3();
  function damp(cur, to, vel, key, smooth, dt) {
    const omega = 2 / smooth;
    const x = omega * dt;
    const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = cur - to;
    const temp = (vel[key] + omega * change) * dt;
    vel[key] = (vel[key] - omega * temp) * k;
    return to + (change + temp) * k;
  }
  function moveCamera(dt) {
    const smooth = 1.25 / (goal.speed || 2.6); // ~0.48 s to settle for ordinary moves
    // the point looked at
    const tv = controls.target;
    const tmp = { x: camVel.t.x, y: camVel.t.y, z: camVel.t.z };
    tv.x = damp(tv.x, goal.target.x, tmp, 'x', smooth, dt);
    tv.y = damp(tv.y, goal.target.y, tmp, 'y', smooth, dt);
    tv.z = damp(tv.z, goal.target.z, tmp, 'z', smooth, dt);
    camVel.t.set(tmp.x, tmp.y, tmp.z);
    // the camera around it, in spherical coordinates (shortest way round)
    sphA.setFromVector3(offA.copy(camera.position).sub(tv));
    sphB.setFromVector3(offA.copy(goal.pos).sub(goal.target));
    let dTh = sphB.theta - sphA.theta;
    while (dTh > Math.PI) dTh -= Math.PI * 2;
    while (dTh < -Math.PI) dTh += Math.PI * 2;
    const th = damp(sphA.theta, sphA.theta + dTh, camVel, 'th', smooth, dt);
    const ph = damp(sphA.phi, sphB.phi, camVel, 'ph', smooth, dt);
    const r = damp(sphA.radius, sphB.radius, camVel, 'r', smooth, dt);
    sphA.set(r, Math.min(Math.PI * 0.49, Math.max(0.05, ph)), th);
    camera.position.copy(tv).add(offA.setFromSpherical(sphA));
    const settled = camera.position.distanceTo(goal.pos) < 0.01 && tv.distanceTo(goal.target) < 0.01 && Math.abs(camVel.r) + Math.abs(camVel.th) + Math.abs(camVel.ph) + camVel.t.length() < 0.01;
    if (settled) { goal = null; camVel.reset(); }
  }
  const overview = () => { goal = camMode === 'top' ? topPose() : overviewPose(); };
  const followOn = () => camMode === 'follow';
  const focusTile = (i, force) => { if (followOn() || force) goal = tilePose(i); };
  // A decision card (buy or auction) sits in the middle of the screen: aim nearer, a touch higher, so the
  // space you landed on (and your piece) shows above the card instead of behind it.
  const frameForCard = (i) => {
    if (!followOn()) return;
    const p = tilePose(i);
    const t = tileInfo(i);
    const out = new THREE.Vector3(t.x, 0, t.z).normalize();
    const portrait = camera.aspect < 0.9;
    p.target.addScaledVector(out, portrait ? 2.1 : 1.35).setY(0.1);
    p.pos.addScaledVector(out, portrait ? 0.6 : 0.5).setY(p.pos.y + (portrait ? 0.6 : 0.5));
    goal = p;
  };
  // The dice are thrown where the player is (like the real thing), not in the middle of the board.
  const sideNormal = (t) => (t.corner ? new THREE.Vector3(t.x, 0, t.z).normalize() : new THREE.Vector3(...[[0, 0, 1], [-1, 0, 0], [0, 0, -1], [1, 0, 0]][t.side]));
  let throwFrom = 0;
  const focusDice = (i = throwFrom) => {
    if (!followOn()) return;
    const a = tileInfo(i);
    const b = tileInfo(nxt(i, 1));
    const mid = new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    const out = sideNormal(a.corner ? b : a);
    const portrait = camera.aspect < 0.9;
    const fwd = forwardAt(i);
    goal = {
      pos: mid.clone().addScaledVector(out, portrait ? 5.0 : 3.6).addScaledVector(fwd, portrait ? -1.2 : -1.9).setY(portrait ? 6.4 : 3.3),
      target: mid.clone().addScaledVector(out, 0.15).addScaledVector(fwd, portrait ? 0.9 : 1.2).setY(0.3),
    };
  };

  // ---------- dice ----------
  const dieMats = FACE_VALUES.map((n) => new THREE.MeshStandardMaterial({ map: dieFace(n), roughness: 0.25 }));
  const dice = [0, 1].map(() => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.46, 0.46, 4, 0.08), dieMats);
    m.castShadow = true;
    m.visible = false;
    scene.add(m);
    return m;
  });
  const DICE_REST = [new THREE.Vector3(), new THREE.Vector3()];
  const HAND = [new THREE.Vector3(), new THREE.Vector3()];
  // Held just in front of the player's piece (camera side); they land on the space ahead.
  function placeDiceFor(i) {
    throwFrom = i;
    const a = tileInfo(i);
    const outA = sideNormal(a);
    const tanA = new THREE.Vector3(-outA.z, 0, outA.x);
    HAND[0].set(a.x, 0, a.z).addScaledVector(outA, 1.5).addScaledVector(tanA, -0.25).setY(1.5);
    HAND[1].set(a.x, 0, a.z).addScaledVector(outA, 1.55).addScaledVector(tanA, 0.2).setY(1.62);
    const taken = (j) => [...pawns.values()].some((pw) => pw.group.visible && pw.pos === j);
    let land = nxt(i, 1);
    for (let k = 1, j = nxt(i, 1); k <= 3; k++, j = nxt(j, 1)) if (!taken(j)) { land = j; break; }
    const b = tileInfo(land);
    const outB = sideNormal(b);
    const tanB = new THREE.Vector3(-outB.z, 0, outB.x);
    const spread = b.corner ? 0.34 : 0.255;
    DICE_REST[0].set(b.x, 0, b.z).addScaledVector(tanB, -spread).addScaledVector(outB, rand(0.04, 0.14)).setY(TILE_H + 0.23);
    DICE_REST[1].set(b.x, 0, b.z).addScaledVector(tanB, spread).addScaledVector(outB, rand(0.16, 0.3)).setY(TILE_H + 0.23);
  }
  placeDiceFor(0);
  let holding = false;
  // Hold to roll: the dice rattle in your hand, shaking harder as the power builds.
  function holdDice(on, power = 0, i = throwFrom) {
    holding = on;
    holdPower = power;
    if (on) { placeDiceFor(i); dice.forEach((d, k) => { d.visible = true; d.scale.setScalar(1); d.position.copy(HAND[k]); }); focusDice(i); }
  }
  // Once the piece sets off, the dice shrink away so they don't sit on the street names.
  function hideDice() {
    if (!dice[0].visible) return;
    animate(350, (e) => dice.forEach((d) => d.scale.setScalar(Math.max(0.01, 1 - e)))).then(() => dice.forEach((d) => { d.visible = false; d.scale.setScalar(1); }));
  }
  let holdPower = 0;
  function setHoldPower(p) { holdPower = p; }
  async function rollDice(values, power = 0.5, from = throwFrom) {
    const wasHolding = holding && from === throwFrom;
    holding = false;
    if (!wasHolding) placeDiceFor(from);
    dice.forEach((d) => d.scale.setScalar(1));
    const pw = Math.max(0, Math.min(1, power));
    const spinMul = 0.6 + pw * 1.4;
    const spins = dice.map(() => new THREE.Vector3((3 + Math.random() * 3) * Math.PI * spinMul * (Math.random() < 0.5 ? -1 : 1), (2 + Math.random() * 2) * Math.PI * spinMul, (3 + Math.random() * 3) * Math.PI * spinMul));
    const finals = values.map((v) => { const [x, z] = FACE_UP[v]; return new THREE.Euler(x, rand(-0.6, 0.6), z, 'YXZ'); });
    const starts = dice.map((d, k) => (wasHolding && d.visible && d.position.y > 0.5 ? d.position.clone() : HAND[k].clone()));
    const peak = 1.2 + pw * 3.2;
    const duration = 1000 + pw * 900;
    const bounces = 2 + pw * 2.5;
    focusDice(from);
    dice.forEach((d) => { d.visible = true; d.rotation.order = 'YXZ'; });
    await animate(duration, (e, raw) => {
      dice.forEach((d, k) => {
        const tt = Math.min(1, raw * 1.04 + k * 0.03);
        const travel = Math.min(1, tt * 1.6);
        d.position.lerpVectors(starts[k], DICE_REST[k], 1 - (1 - travel) ** 2);
        const rest = DICE_REST[k].y;
        const arc = travel < 1 ? Math.sin(travel * Math.PI) * peak * 0.6 * (1 - travel * 0.4) + (starts[k].y - rest) * (1 - travel) : 0;
        const bounce = travel >= 1 ? Math.abs(Math.sin(((tt - 0.625) / 0.375) * Math.PI * bounces)) * (1 - tt) * (0.3 + pw * 0.5) : 0;
        d.position.y = rest + arc + bounce;
        const left = (1 - tt) ** 2;
        d.rotation.set(finals[k].x + spins[k].x * left, finals[k].y + spins[k].y * left, finals[k].z + spins[k].z * left);
      });
    }, (x) => x);
  }

  // ---------- pawn movement ----------
  // ---------- piece movement: flowing hops, not a stiff slide ----------
  // Each hop eases in and out, arcs, squashes on take-off and landing, stretches in the air and leans
  // into the direction of travel. Across a walk the piece builds up speed and slows for the last space.
  const easeInOutSine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
  const up = new THREE.Vector3(0, 1, 0);
  // How each character moves. The roadster drives instead (see drive below); the classic pieces hop.
  const STYLES = {
    dwarf: { h: 0.45, d: 1.18, squash: 1.9, lean: 0.12, land: 'dust' }, // short, heavy stomps
    rogue: { h: 0.35, d: 0.78, squash: 0.4, lean: 0.75, trail: '#3a3550' }, // low, quick dashes
    queen: { h: 0.28, d: 1.1, squash: 0, lean: 0, spin: 0.6, trail: '#ff9ad5' }, // a regal glide
    hermes: { h: 1.9, d: 1.06, squash: 0.7, lean: 0.4, trail: '#ffd34d' }, // soaring, winged leaps
  };
  const DEFAULT_STYLE = { h: 1, d: 1, squash: 1, lean: 1 };
  function hopTo(pw, i, dur = 340, height = 0.42, final = false) {
    const st = STYLES[pw.kind] || DEFAULT_STYLE;
    dur *= st.d; height *= st.h;
    let trailAt = 0;
    if (pw.group.scale.x !== 1) { const s0 = pw.group.scale.x; animate(Math.min(dur, 260), (e) => pw.group.scale.setScalar(s0 + (1 - s0) * e)); }
    const from = pw.group.position.clone();
    const to = slotPos(i, 0, 1);
    const fromRot = pw.group.rotation.y;
    let toRot = tileInfo(i).rot;
    while (toRot - fromRot > Math.PI) toRot -= Math.PI * 2;
    while (fromRot - toRot > Math.PI) toRot += Math.PI * 2;
    const dir = to.clone().sub(from).setY(0).normalize();
    const axisWorld = new THREE.Vector3().crossVectors(up, dir).normalize();
    return animate(dur, (e) => {
      const t = easeInOutSine(e);
      pw.group.position.lerpVectors(from, to, t);
      pw.group.position.y = TILE_H + 4 * height * e * (1 - e);
      pw.group.rotation.y = fromRot + (toRot - fromRot) * t;
      // squash before leaving, stretch in the air, squash on landing
      const sq0 = e < 0.12 ? 1 - 0.18 * Math.sin((e / 0.12) * Math.PI / 2) * (1 - e / 0.12)
        : e > 0.82 ? 1 - 0.2 * Math.sin(((e - 0.82) / 0.18) * Math.PI)
          : 1 + 0.1 * Math.sin(((e - 0.12) / 0.7) * Math.PI);
      const sq = 1 + (sq0 - 1) * st.squash;
      pw.token.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      // lean forward on the way up, back to level on landing
      const axis = axisWorld.clone().applyQuaternion(pw.group.quaternion.clone().invert());
      pw.token.quaternion.setFromAxisAngle(axis, Math.sin(e * Math.PI) * 0.28 * st.lean);
      if (st.spin) pw.token.rotateY(Math.sin(e * Math.PI) * st.spin);
      if (st.trail && e - trailAt > 0.22) { trailAt = e; sparkle(pw.group.position, st.trail); }
    }, (x) => x).then(() => {
      pw.pos = i;
      if (st.land === 'dust') puff(pw.group.position);
      if (final) return settle(pw);
      pw.token.scale.set(1, 1, 1);
      pw.token.quaternion.identity();
      return undefined;
    });
  }
  // a little wobble to rest after the last hop, plus a puff of dust
  function settle(pw) {
    puff(pw.group.position);
    return animate(260, (e) => {
      const sq = 1 - Math.sin(e * Math.PI * 2) * 0.12 * (1 - e);
      pw.token.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      pw.token.quaternion.identity();
    }, (x) => x).then(() => { pw.token.scale.set(1, 1, 1); });
  }
  const puffTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  function puff(at) {
    for (let k = 0; k < 7; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#e9e2d4', transparent: true, depthWrite: false, opacity: 0.7 }));
      const a = (k / 7) * Math.PI * 2;
      sp.position.set(at.x, TILE_H + 0.05, at.z);
      sp.scale.setScalar(0.12);
      scene.add(sp);
      animate(520, (e) => {
        sp.position.set(at.x + Math.cos(a) * 0.32 * e, TILE_H + 0.05 + 0.12 * e, at.z + Math.sin(a) * 0.32 * e);
        sp.scale.setScalar(0.12 + 0.22 * e);
        sp.material.opacity = 0.7 * (1 - e);
      }, (x) => 1 - (1 - x) ** 2).then(() => { scene.remove(sp); sp.material.dispose(); });
    }
  }
  let payday = 200;
  // The roadster really drives: one smooth run along the spaces, leaning into corners and puffing exhaust,
  // then it skids sideways into its parking spot. (Its nose is the model's -x.)
  // the spaces a move passes through (the server sends the path; otherwise follow the open ring)
  const routeOf = (from, steps, dir, route) => (route && route.length === steps ? route : Array.from({ length: steps }, (_, k) => { let p = from; for (let j = 0; j <= k; j++) p = nxt(p, dir); return p; }));
  async function drive(pw, from, steps, dir, onStep, route) {
    pw.pid = pw.pid || [...pawns.entries()].find(([, x]) => x === pw)[0];
    const rt = routeOf(from, steps, dir, route);
    const pts = [pw.group.position.clone().setY(TILE_H)];
    for (let k = 1; k <= steps; k++) pts.push(slotPos(rt[k - 1], 0, 1));
    const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const to = rt[steps - 1];
    const g0 = pw.group.rotation.y;
    let restRot = tileInfo(to).rot;
    while (restRot - g0 > Math.PI) restRot -= Math.PI * 2;
    while (g0 - restRot > Math.PI) restRot += Math.PI * 2;
    pw.token.rotation.order = 'YXZ';
    const yawOf = (tan) => Math.atan2(tan.z, -tan.x);
    let yaw = yawOf(path.getTangentAt(0)) - g0;
    let prevYaw = yaw;
    let passed = 0;
    let smokeAt = 0;
    const total = 260 + steps * 230;
    focusTile(rt[0]);
    await animate(total, (e, raw) => {
      // pull away, cruise, brake into the last space
      const u = easeInOutSine(e);
      const p = path.getPointAt(u);
      pw.group.position.set(p.x, TILE_H + Math.abs(Math.sin(raw * total / 70)) * 0.008, p.z);
      // turn smoothly towards the road ahead
      let want = yawOf(path.getTangentAt(Math.min(0.999, u + 0.02))) - g0;
      while (want - yaw > Math.PI) want -= Math.PI * 2;
      while (yaw - want > Math.PI) want += Math.PI * 2;
      yaw += (want - yaw) * 0.25;
      const turn = yaw - prevYaw; prevYaw = yaw;
      // body roll into corners and a nose lift as it pulls away
      pw.token.rotation.set(Math.max(-0.3, Math.min(0.3, -turn * 6)), yaw, e < 0.15 ? Math.sin((e / 0.15) * Math.PI) * 0.08 : 0);
      // spaces it passes count down as usual
      const along = Math.floor(u * steps + 1e-6);
      while (passed < along) {
        passed++;
        const pos = rt[passed - 1];
        if (passed < steps) focusTile(rt[passed]);
        if (onStep) onStep(passed, steps, pos);
        if (pos === 0 && dir > 0 && payday > 0) float(pw.pid, `+$${payday}`, '#3ecf8e');
      }
      if (raw - smokeAt > 0.05) {
        smokeAt = raw;
        const back = new THREE.Vector3(Math.cos(yaw + g0), 0, -Math.sin(yaw + g0)).multiplyScalar(0.22);
        sparkle(pw.group.position.clone().add(back).setY(TILE_H - 0.15), '#cfcfcf');
      }
    }, (x) => x);
    while (passed < steps) { passed++; if (onStep) onStep(passed, steps, rt[passed - 1]); }
    // the skid: swing round into the parking pose, overshooting a touch, with tyre smoke
    const y0 = pw.token.rotation.y + g0 - restRot;
    pw.group.rotation.y = restRot;
    const slide = new THREE.Vector3(Math.cos(yaw + g0), 0, -Math.sin(yaw + g0)).multiplyScalar(-0.12);
    const at = pw.group.position.clone();
    puff(at);
    await animate(520, (e) => {
      const k = Math.sin(e * Math.PI / 2);
      pw.token.rotation.set(Math.sin(e * Math.PI) * 0.12, y0 * (1 - e) - Math.sin(e * Math.PI) * 0.35 * Math.sign(y0 || 1), 0);
      pw.group.position.copy(at).addScaledVector(slide, k - k * k * 0.6);
    }, (x) => 1 - (1 - x) ** 3);
    pw.token.rotation.set(0, 0, 0);
    pw.token.rotation.order = 'XYZ';
    pw.group.position.copy(slotPos(to, 0, 1));
    pw.pos = to;
    return to;
  }
  async function walk(pid, from, steps, dir = 1, onStep, route) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    if (pw.kind === 'car' && steps > 0) {
      const end = await drive(pw, from, steps, dir, onStep, route);
      pw.busy = false;
      return end;
    }
    const rt = routeOf(from, steps, dir, route);
    let pos = from;
    for (let k = 0; k < steps; k++) {
      pos = rt[k];
      focusTile(pos);
      // speed builds up over the first hops and eases off into the last one
      const ramp = Math.min(1, k / 2, (steps - 1 - k) / 1.5);
      const dur = 380 - 130 * Math.max(0, ramp);
      // eslint-disable-next-line no-await-in-loop
      await hopTo(pw, pos, dur, 0.34 + 0.12 * (1 - Math.max(0, ramp)), k === steps - 1);
      if (onStep) onStep(k + 1, steps, pos);
      if (pos === 0 && dir > 0 && payday > 0) float(pid, `+$${payday}`, '#3ecf8e');
    }
    pw.busy = false;
    return pos;
  }
  // Card moves (Advance to Payday, nearest ride, ...): one quick swooping flight with a sparkle trail,
  // instead of hopping across every space.
  async function flyTo(pid, to, bonus = 0) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    const from = pw.group.position.clone();
    const end = slotPos(to, 0, 1);
    const start = pw.pos;
    let steps = 0; const mid = [];
    for (let p = start; steps < 48; steps++) { p = nxt(p, 1); if (p === to) { steps++; break; } mid.push(p); }
    const pts = [from];
    mid.forEach((p) => pts.push(slotPos(p, 0, 1)));
    pts.push(end);
    const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const fromRot = pw.group.rotation.y;
    let toRot = tileInfo(to).rot;
    while (toRot - fromRot > Math.PI) toRot -= Math.PI * 2;
    while (fromRot - toRot > Math.PI) toRot += Math.PI * 2;
    focusTile(to);
    const peak = Math.min(1.6, 0.8 + steps * 0.05);
    let lastTrail = 0;
    await animate(Math.min(1500, 650 + steps * 40), (e, raw) => {
      const t = easeInOutSine(e);
      pw.group.position.copy(path.getPointAt(t));
      pw.group.position.y = TILE_H + 4 * peak * t * (1 - t);
      pw.group.rotation.y = fromRot + (toRot - fromRot) * t;
      pw.token.rotation.y = t * Math.PI * 2;
      const sq = 1 + Math.sin(t * Math.PI) * 0.12;
      pw.token.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      if (raw - lastTrail > 0.06) { lastTrail = raw; sparkle(pw.group.position); }
    }, (x) => x);
    pw.token.rotation.set(0, 0, 0);
    pw.pos = to;
    await settle(pw);
    if (bonus > 0) float(pid, `+$${bonus}`, '#3ecf8e');
    pw.busy = false;
  }
  function sparkle(at, color = '#ffe27a') {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 }));
    sp.position.copy(at).add(new THREE.Vector3(rand(-0.06, 0.06), 0.25, rand(-0.06, 0.06)));
    sp.scale.setScalar(0.22);
    scene.add(sp);
    animate(500, (e) => { sp.scale.setScalar(0.22 * (1 - e) + 0.02); sp.material.opacity = 0.9 * (1 - e); }).then(() => { scene.remove(sp); sp.material.dispose(); });
  }
  async function jump(pid, to) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    const from = pw.group.position.clone();
    const end = slotPos(to, 0, 1);
    focusTile(to);
    await animate(1100, (e) => {
      const t = easeInOutSine(e);
      pw.group.position.lerpVectors(from, end, t);
      pw.group.position.y = TILE_H + 4 * 2.6 * e * (1 - e);
      pw.token.rotation.y = t * Math.PI * 4;
      pw.token.rotation.z = Math.sin(e * Math.PI) * 0.5;
    }, (x) => x);
    pw.token.rotation.set(0, 0, 0);
    pw.pos = to;
    await settle(pw);
    pw.busy = false;
  }

  // ---------- where you'll land ----------
  const pillarTex = canvasTex(4, 128, (g2, W, H) => { const gr = g2.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.85)'); g2.fillStyle = gr; g2.fillRect(0, 0, W, H); });
  // Upright numbered tablets on every space of the route (1, 2, 3 ... up to where you'll land), rising one
  // after another; the last one is bigger, in your colour, with your piece. Each drops away as you pass it.
  const tabletTex = new Map();
  function tabletFace(text, bg, emoji) {
    const key = `${text}|${bg}|${emoji || ''}`;
    if (tabletTex.has(key)) return tabletTex.get(key);
    const tex = canvasTex(128, 180, (g2, W, H) => {
      g2.fillStyle = bg; g2.beginPath(); g2.roundRect(4, 4, W - 8, H - 8, 18); g2.fill();
      g2.lineWidth = 5; g2.strokeStyle = 'rgba(255,255,255,.55)'; g2.stroke();
      g2.fillStyle = '#ffffff'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      if (emoji) { g2.font = `46px ${FONT}`; g2.fillText(emoji, W / 2, 48); }
      g2.font = `800 ${text.length > 2 ? 54 : 84}px ${FONT}`;
      g2.fillText(text, W / 2, emoji ? 122 : H / 2 + 4);
    });
    tabletTex.set(key, tex);
    return tex;
  }
  const tabletSide = new THREE.MeshStandardMaterial({ color: '#141830', roughness: 0.5, metalness: 0.3 });
  tabletSide.userData.keep = true;
  function makeTablet(i, text, bg, emoji, big) {
    const t = tileInfo(i);
    const w = big ? 0.4 : 0.3;
    const h = big ? 0.6 : 0.42;
    const face = new THREE.MeshStandardMaterial({ map: tabletFace(text, bg, emoji), roughness: 0.45, emissive: '#ffffff', emissiveMap: tabletFace(text, bg, emoji), emissiveIntensity: 0.35 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), [tabletSide, tabletSide, tabletSide, tabletSide, face, face]);
    mesh.geometry.translate(0, h / 2, 0);
    mesh.castShadow = true;
    // stand toward the board's middle, facing outwards (towards the camera)
    const out = Math.abs(t.x) > Math.abs(t.z) ? new THREE.Vector3(Math.sign(t.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(t.z));
    mesh.position.set(t.x, TILE_H, t.z).addScaledVector(out, t.corner ? -0.5 : -0.4);
    mesh.rotation.y = Math.atan2(out.x, out.z);
    return mesh;
  }
  let target = null;
  function showTarget(i, color, label, emoji, from = null, steps = 0) {
    hideTarget(true);
    const g = new THREE.Group();
    scene.add(g);
    const tablets = [];
    const route = from != null && steps > 0 && steps <= 24 ? routeOf(from, steps, 1) : [i];
    route.forEach((sp, k) => {
      const last = k === route.length - 1;
      const m = makeTablet(sp, last ? label : String(k + 1), last ? color : '#262c4d', last ? emoji : null, last);
      m.scale.set(1, 0.01, 1);
      g.add(m);
      tablets.push(m);
      setTimeout(() => { if (m.parent) animate(320, (e) => m.scale.set(1, Math.max(0.01, e), 1), easeOutBack); }, k * 70);
    });
    const t = tileInfo(i);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.48, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.position.set(t.x, TILE_H + 0.012, t.z);
    ring.renderOrder = 6;
    g.add(ring);
    target = { g, tablets, ring };
  }
  // the piece reached step n of its route: that tablet drops away (the last one stays until the move ends)
  function passStep(n) {
    if (!target) return;
    const m = target.tablets[n - 1];
    if (!m || m.userData.gone) return;
    // arriving: the ring fades too, so nothing overlaps the piece where it stands
    if (n >= target.tablets.length) { const r = target.ring; animate(260, (e) => { r.material.opacity = 0.85 * (1 - e); }).then(() => { r.visible = false; }); }
    m.userData.gone = true;
    animate(220, (e) => m.scale.set(1, Math.max(0.01, 1 - e), 1)).then(() => { m.visible = false; });
  }
  function hideTarget(now = false) {
    if (!target) return;
    const tg = target;
    target = null;
    const done = () => { scene.remove(tg.g); tg.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); };
    if (now) done(); else animate(260, (e) => tg.g.children.forEach((m) => m.scale.set(1, Math.max(0.01, 1 - e), 1))).then(done);
  }

  // ---------- money changing hands: banknotes fly from the payer to whoever is paid ----------
  // The bank sits above the plaza. More money, more notes.
  const BANK = new THREE.Vector3(0, 2.2, 0);
  const billMat = new THREE.MeshStandardMaterial({ map: canvasTex(128, 64, (g2) => {
    g2.fillStyle = '#2f9e5b'; g2.fillRect(0, 0, 128, 64);
    g2.strokeStyle = '#d9f5e3'; g2.lineWidth = 4; g2.strokeRect(5, 5, 118, 54);
    g2.fillStyle = '#d9f5e3'; g2.beginPath(); g2.arc(64, 32, 17, 0, Math.PI * 2); g2.fill();
    g2.fillStyle = '#1f6e40'; g2.font = `800 26px ${FONT}`; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('$', 64, 33);
  }), side: THREE.DoubleSide, roughness: 0.6, metalness: 0, emissive: '#1f6e40', emissiveIntensity: 0.25 });
  billMat.userData.keep = true;
  const billGeo = new THREE.PlaneGeometry(0.32, 0.16);
  const spotOf = (pid) => { const pw = pid && pawns.get(pid); return pw && pw.group.visible ? pw.group.position.clone().setY(TILE_H + 0.45) : BANK.clone(); };
  function cashFlow(fromPid, toPid, amount) {
    const a = spotOf(fromPid);
    const b = spotOf(toPid);
    if (a.distanceTo(b) < 0.05) return Promise.resolve();
    const n = Math.max(5, Math.min(18, Math.round(5 + amount / 50)));
    const dist = a.distanceTo(b);
    const jobs = [];
    for (let k = 0; k < n; k++) {
      const bill = new THREE.Mesh(billGeo, billMat);
      bill.position.copy(a);
      bill.castShadow = true;
      scene.add(bill);
      const side = new THREE.Vector3(rand(-0.25, 0.25), 0, rand(-0.25, 0.25));
      const spin = new THREE.Vector3(rand(4, 9), rand(2, 6), rand(4, 9));
      jobs.push(new Promise((res) => setTimeout(() => {
        animate(700 + dist * 70, (e) => {
          bill.position.lerpVectors(a, b, e).add(side.clone().multiplyScalar(Math.sin(e * Math.PI)));
          bill.position.y += Math.sin(e * Math.PI) * (0.7 + dist * 0.08);
          bill.rotation.set(spin.x * e, spin.y * e, spin.z * e);
          bill.scale.setScalar(e > 0.85 ? Math.max(0.01, (1 - e) / 0.15) : 1);
        }, easeInOutSine).then(() => { scene.remove(bill); res(); });
      }, k * 55)));
    }
    return Promise.all(jobs);
  }

  // ---------- busted: police cars, cell bars and a helicopter to jail ----------
  const blinkers = [];
  const spinners = [];
  function makePoliceCar() {
    const g = new THREE.Group();
    const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    part(new RoundedBoxGeometry(0.52, 0.12, 0.25, 2, 0.04), std('#10131d', { metalness: 0.7, roughness: 0.2 }), 0, 0.1, 0);
    part(new RoundedBoxGeometry(0.24, 0.115, 0.255, 2, 0.03), std('#f3f5f9', { metalness: 0.4, roughness: 0.25 }), -0.01, 0.1, 0);
    part(new RoundedBoxGeometry(0.25, 0.1, 0.21, 2, 0.03), std('#8fb9ff', { metalness: 0.6, roughness: 0.05 }), -0.03, 0.2, 0);
    const red = part(new THREE.BoxGeometry(0.05, 0.035, 0.085), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff1a1a', emissiveIntensity: 5 }), -0.03, 0.27, -0.048);
    const blue = part(new THREE.BoxGeometry(0.05, 0.035, 0.085), new THREE.MeshStandardMaterial({ color: '#003', emissive: '#1a55ff', emissiveIntensity: 5 }), -0.03, 0.27, 0.048);
    for (const z of [-0.07, 0.07]) part(new THREE.BoxGeometry(0.02, 0.03, 0.04), headMat, 0.265, 0.1, z);
    for (const [x, z] of [[0.16, 0.13], [-0.16, 0.13], [0.16, -0.13], [-0.16, -0.13]]) { const w = part(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14), std('#111'), x, 0.05, z); w.rotation.x = Math.PI / 2; }
    blinkers.push({ red, blue });
    return g;
  }
  function makeHelicopter() {
    const g = new THREE.Group();
    const navy = std('#18233f', { metalness: 0.6, roughness: 0.25 });
    const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    part(new THREE.SphereGeometry(0.26, 24, 16), navy, 0, 0, 0).scale.set(1.6, 1, 1);
    part(new THREE.SphereGeometry(0.2, 20, 14), std('#9fd0ff', { metalness: 0.7, roughness: 0.03 }), 0.2, 0.03, 0).scale.set(1, 0.85, 1.05);
    part(new THREE.BoxGeometry(0.42, 0.03, 0.27), std('#f2f4f8', { metalness: 0.3 }), -0.02, -0.02, 0);
    part(new THREE.CylinderGeometry(0.05, 0.08, 0.75, 12), navy, -0.6, 0.06, 0).rotation.z = Math.PI / 2;
    part(new THREE.BoxGeometry(0.12, 0.2, 0.02), navy, -0.95, 0.15, 0);
    const tail = part(new THREE.BoxGeometry(0.02, 0.22, 0.03), std('#d9dde6', { metalness: 0.8 }), -0.95, 0.15, 0.03);
    for (const z of [-0.17, 0.17]) { part(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 8), std('#2a2f3a'), 0, -0.3, z).rotation.z = Math.PI / 2; part(new THREE.CylinderGeometry(0.012, 0.012, 0.15, 8), std('#2a2f3a'), 0.12, -0.23, z); part(new THREE.CylinderGeometry(0.012, 0.012, 0.15, 8), std('#2a2f3a'), -0.12, -0.23, z); }
    const mast = part(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), std('#2a2f3a'), 0, 0.3, 0);
    const rotor = new THREE.Group(); rotor.position.set(0, 0.37, 0); g.add(rotor);
    for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.012, 0.06), std('#1a1d24', { metalness: 0.5 })); b.rotation.y = r; rotor.add(b); }
    if (!heliModel) spinners.push({ obj: rotor, axis: 'y', speed: 38 }, { obj: tail, axis: 'z', speed: 50 });
    const red = part(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff1a1a', emissiveIntensity: 5 }), -0.95, 0.27, 0);
    const blue = part(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: '#003', emissive: '#1a55ff', emissiveIntensity: 5 }), 0, -0.26, 0);
    blinkers.push({ red, blue });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 24, 1, true).translate(0, -1.1, 0), new THREE.MeshBasicMaterial({ color: '#fff4cc', map: pillarTex, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beam.rotation.x = Math.PI; // the gradient fades out near the helicopter
    beam.position.set(0.25, -0.2, 0);
    beam.material.map = pillarTex;
    const beamPivotH = new THREE.Group(); beamPivotH.add(beam); beam.rotation.x = 0; beam.position.set(0, 0, 0);
    beamPivotH.position.set(0.25, -0.2, 0);
    g.add(beamPivotH);
    if (heliModel) {
      // the detailed helicopter: swap the simple body for it, keep the beacons and the searchlight
      [...g.children].forEach((ch) => { if (ch !== red && ch !== blue && ch !== beamPivotH) g.remove(ch); });
      const model = heliModel.clone(true);
      const wrap = new THREE.Group();
      wrap.rotation.y = Math.PI / 2; // its nose points +z; the flight code flies nose-first along +x
      wrap.scale.setScalar(1.45);
      wrap.position.y = -0.3;
      wrap.add(model);
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.sharedGeo = true; } });
      const main = model.getObjectByName('rotor');
      const tailR = model.getObjectByName('tail');
      if (main) spinners.push({ obj: main, axis: 'y', speed: 34 });
      if (tailR) spinners.push({ obj: tailR, axis: (tailR.userData && tailR.userData.axis) || 'x', speed: 52 });
      g.add(wrap);
      red.position.set(-0.95, 0.14, 0);
      blue.position.set(0.1, -0.3, 0);
      return g;
    }
    g.scale.setScalar(0.85);
    return g;
  }
  // point the helicopter's nose (its +x) towards a spot, staying level: heading only, so a tilt can be added safely
  const headTo = (obj, from, to) => { const dx = to.x - from.x; const dz = to.z - from.z; if (dx * dx + dz * dz > 1e-6) obj.rotation.set(0, Math.atan2(-dz, dx), obj.rotation.z); };
  function makeCage() {
    const g = new THREE.Group();
    const metal = std('#2b2f38', { metalness: 0.9, roughness: 0.3 });
    const s2 = 0.3;
    for (let k = 0; k < 16; k++) {
      const side = Math.floor(k / 4); const f = (k % 4) / 4;
      const [x, z] = [[-s2 + f * 2 * s2, -s2], [s2, -s2 + f * 2 * s2], [s2 - f * 2 * s2, s2], [-s2, s2 - f * 2 * s2]][side];
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.82, 8), metal);
      bar.position.set(x, 0.41, z); bar.castShadow = true; g.add(bar);
    }
    for (const y of [0.01, 0.82]) { const ring = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.035, 0.64), metal); ring.position.y = y; g.add(ring); }
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 16), metal); hook.position.y = 0.9; g.add(hook);
    return g;
  }
  const easeOutCubic = (x) => 1 - (1 - x) ** 3;
  async function arrest(pid, to, fx = {}) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    hideTarget(true);
    const from = tileInfo(pw.pos);
    const at = pw.group.position.clone();
    const out = sideNormal(from);
    const tan = new THREE.Vector3(-out.z, 0, out.x);
    const cine = followOn();
    const shot = (center, back, height) => { if (cine) goal = { pos: center.clone().addScaledVector(out, back).setY(height), target: center.clone().setY(0.35) }; };
    shot(at, 4.8, 3.4);
    // 1) two cruisers race along the ring road to you, lights flashing
    const roadDist = 6.35 * (Math.abs(out.x) + Math.abs(out.z)) - new THREE.Vector3(at.x, 0, at.z).dot(out);
    const roadPoint = new THREE.Vector3(at.x, -0.282, at.z).addScaledVector(out, roadDist);
    const cars = [-1, 1].map((side) => {
      const c = makePoliceCar();
      const start = roadPoint.clone().addScaledVector(tan, side * 5.5);
      const stop = roadPoint.clone().addScaledVector(tan, side * 0.55);
      const h = stop.clone().sub(start).normalize();
      c.position.copy(start);
      c.rotation.y = Math.atan2(-h.z, h.x);
      c.userData = { start, stop, h };
      scene.add(c);
      return c;
    });
    if (fx.onCars) fx.onCars();
    await animate(1500, (e) => cars.forEach((c) => c.position.lerpVectors(c.userData.start, c.userData.stop, easeOutCubic(e))), (x) => x);
    // a quick skid to face the board
    const yaw = cars.map((c) => c.rotation.y);
    animate(320, (e) => cars.forEach((c, k) => { c.rotation.y = yaw[k] + (k ? -1 : 1) * 0.6 * easeOutCubic(e); }));
    // 2) the bars slam down around the piece
    const cage = makeCage();
    cage.position.set(at.x, TILE_H + 2.4, at.z);
    cage.rotation.y = from.rot;
    scene.add(cage);
    await animate(360, (e) => { cage.position.y = TILE_H + 2.4 * (1 - e * e); }, (x) => x);
    if (fx.onBars) fx.onBars();
    await animate(220, (e) => { cage.position.y = TILE_H + Math.abs(Math.sin(e * Math.PI)) * 0.06 * (1 - e); });
    // 3) the police helicopter swoops in and hovers, searchlight on you
    const heli = makeHelicopter();
    const hover = at.clone().setY(TILE_H + 1.75);
    const heliStart = at.clone().addScaledVector(out, 9).addScaledVector(tan, -3).setY(6);
    heli.position.copy(heliStart);
    heli.rotation.set(0, 0, 0);
    headTo(heli, heliStart, hover);
    scene.add(heli);
    if (fx.onHeli) fx.onHeli();
    // pull back and look up so the helicopter, the cage and the piece are all in frame
    if (cine) goal = { pos: at.clone().addScaledVector(out, 7.2).setY(4.4), target: at.clone().setY(1.7) };
    await animate(1400, (e) => {
      heli.position.lerpVectors(heliStart, hover, easeOutCubic(e));
      heli.rotation.z = -0.35 * Math.sin(e * Math.PI) * (1 - e * 0.5);
    }, (x) => x);
    // 4) lift the cage (and the piece in it) and fly to jail
    const jailAt = slotPos(to, 0, 1);
    const carry = (e0, e1, e) => e0.clone().lerp(e1, e);
    const liftTop = hover.clone();
    await animate(600, (e) => {
      const y = TILE_H + (liftTop.y - 1.0 - TILE_H) * easeOutCubic(e);
      cage.position.y = y; pw.group.position.y = y;
    });
    // climb clear of hotels and the Ferris wheel before crossing the board
    const CRUISE = TILE_H + 3.6;
    const climbFrom = heli.position.clone();
    await animate(550, (e) => {
      const y = climbFrom.y + (CRUISE - climbFrom.y) * easeInOutSine(e);
      heli.position.y = y; cage.position.y = y - 1.0; pw.group.position.y = y - 1.0;
    });
    const flyFrom = heli.position.clone();
    const flyTo = new THREE.Vector3(jailAt.x, CRUISE, jailAt.z);
    headTo(heli, flyFrom, flyTo);
    if (cine) {
      // one steady wide shot from the side of the flight path, framing take-off to landing
      const mid = flyFrom.clone().add(flyTo).multiplyScalar(0.5);
      const dir = flyTo.clone().sub(flyFrom).setY(0).normalize();
      let side = new THREE.Vector3(-dir.z, 0, dir.x);
      if (side.dot(new THREE.Vector3(mid.x, 0, mid.z)) < 0) side.negate();
      const span = flyFrom.distanceTo(flyTo);
      goal = { pos: mid.clone().addScaledVector(side, 6 + span * 0.55).setY(CRUISE + 2.2), target: mid.clone().setY(CRUISE - 1.4), speed: 6 };
    }
    const jailTile = tileInfo(to);
    const outJ = sideNormal(jailTile);
    await animate(1500, (e) => {
      const p = carry(flyFrom, flyTo, easeInOutSine(e));
      p.y += Math.sin(e * Math.PI) * 0.4;
      heli.position.copy(p);
      heli.rotation.z = -0.25 * Math.sin(e * Math.PI);
      cage.position.set(p.x, p.y - 1.0, p.z);
      pw.group.position.set(p.x, p.y - 1.0, p.z);
    }, (x) => x);
    // 5) lower into The Don Jail, the helicopter leaves, the bars lift
    await animate(700, (e) => {
      const y = (flyTo.y - 1.0) + (TILE_H - (flyTo.y - 1.0)) * easeOutCubic(e);
      cage.position.y = y; pw.group.position.y = y;
    });
    if (fx.onLand) fx.onLand();
    if (cine) goal = { pos: jailAt.clone().addScaledVector(outJ, 4.6).setY(3.6), target: jailAt.clone().setY(0.4) };
    puff(pw.group.position);
    const away = heli.position.clone().addScaledVector(outJ, 8).setY(8);
    const hFrom = heli.position.clone();
    headTo(heli, hFrom, away);
    animate(1300, (e) => { heli.position.lerpVectors(hFrom, away, e * e); heli.rotation.z = -0.3 * e; }, (x) => x).then(() => { scene.remove(heli); disposeTree(heli); });
    cars.forEach((c) => { const s0 = c.position.clone(); const s1 = s0.clone().addScaledVector(c.userData.h, 6); animate(1500, (e) => c.position.lerpVectors(s0, s1, e * e), (x) => x).then(() => { scene.remove(c); disposeTree(c); }); });
    await animate(900, () => {});
    await animate(500, (e) => { cage.position.y = TILE_H + e * 1.8; cage.scale.setScalar(Math.max(0.01, 1 - e)); });
    scene.remove(cage); disposeTree(cage);
    blinkers.length = 0;
    spinners.length = 0;
    pw.pos = to;
    pw.group.position.copy(jailAt);
    pw.group.rotation.y = jailTile.rot;
    pw.busy = false;
  }

  // ---------- floating text ----------
  const floats = [];
  function float(pid, text, color, cls = '') {
    const pw = pawns.get(pid);
    if (!pw) return;
    const el = document.createElement('div');
    el.className = `float-text ${cls}`;
    el.textContent = text;
    el.style.color = color;
    overlay.appendChild(el);
    floats.push({ el, base: pw.group.position.clone(), start: performance.now() });
  }
  const proj = new THREE.Vector3();
  function updateFloats(now) {
    const w = renderer.domElement.clientWidth;
    const h = renderer.domElement.clientHeight;
    for (let k = floats.length - 1; k >= 0; k--) {
      const f = floats[k];
      const t = (now - f.start) / 1900;
      if (t >= 1) { f.el.remove(); floats.splice(k, 1); continue; }
      proj.copy(f.base); proj.y += 1.3 + t * 1.0;
      proj.project(camera);
      f.el.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px, ${(-proj.y * 0.5 + 0.5) * h}px) translate(-50%, -50%) scale(${1 + Math.sin(Math.min(1, t * 4) * Math.PI) * 0.3})`;
      f.el.style.opacity = String(t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25);
    }
  }

  // ---------- picking ----------
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(tileTops)[0];
    if (hit && onTileClick) onTileClick(hit.object.userData.index);
  });

  // ---------- loop ----------
  // ---------- post-processing: the "miniature board game" look ----------
  // high: smooth edges (MSAA), tilt-shift depth of field, soft bloom, vignette.
  // balanced (phones): tilt-shift, vignette, FXAA. fast: plain rendering.
  // The player's own choice wins. Otherwise start high on PC and step down if this machine can't keep up
  // (remembered per device, so a slow laptop starts at the right level next time).
  let pickedQuality = !!localStorage.getItem('cf_gfx');
  let quality = localStorage.getItem('cf_gfx') || localStorage.getItem('cf_gfx_auto') || (light ? 'balanced' : 'high');
  const perf = { from: performance.now() + 4000, frames: 0, sum: 0 };
  let composer = null;
  let tilt = null;
  let fxaa = null;
  const GradeShader = {
    uniforms: { tDiffuse: { value: null }, time: { value: 0 }, grain: { value: 0 }, ca: { value: 0 }, vig: { value: 0.35 }, sat: { value: 1.12 }, contrast: { value: 1.08 },
      shadowTint: { value: new THREE.Vector3(-0.012, 0.004, 0.03) }, highTint: { value: new THREE.Vector3(0.035, 0.012, -0.02) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float time, grain, ca, vig, sat, contrast; uniform vec3 shadowTint, highTint; varying vec2 vUv;
      void main() {
        vec2 d = vUv - 0.5; vec3 col;
        if (ca > 0.0) { vec2 off = d * dot(d, d) * ca; col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b); }
        else col = texture2D(tDiffuse, vUv).rgb;
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, sat);
        col = (col - 0.5) * contrast + 0.5;
        col += shadowTint * (1.0 - smoothstep(0.0, 0.5, l)) + highTint * smoothstep(0.45, 1.0, l);
        col *= 1.0 - vig * dot(d, d) * 1.7;
        if (grain > 0.0) { float n = fract(sin(dot(vUv * (time + 1.7), vec2(12.9898, 78.233))) * 43758.5453); col += (n - 0.5) * grain; }
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }`,
  };
  const GradeOutFrag = `precision highp float;
    uniform sampler2D tDiffuse; uniform float time, grain, ca, vig, sat, contrast, v, r; uniform vec3 shadowTint, highTint;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    varying vec2 vUv;
    vec3 outp(vec3 c) {
      #ifdef ACES_FILMIC_TONE_MAPPING
        c = ACESFilmicToneMapping(c);
      #endif
      #ifdef SRGB_TRANSFER
        c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
      #endif
      return c;
    }
    // the vertical half of the tilt-shift blur (same 9 taps and weights as three's VerticalTiltShiftShader)
    vec3 blurAt(vec2 uv) {
      float vv = v * abs(r - uv.y);
      if (vv < v * 0.06) return texture2D(tDiffuse, uv).rgb;
      vec3 s = texture2D(tDiffuse, uv).rgb * 0.1633;
      s += (texture2D(tDiffuse, uv - vec2(0.0, vv)).rgb + texture2D(tDiffuse, uv + vec2(0.0, vv)).rgb) * 0.1531;
      s += (texture2D(tDiffuse, uv - vec2(0.0, 2.0 * vv)).rgb + texture2D(tDiffuse, uv + vec2(0.0, 2.0 * vv)).rgb) * 0.12245;
      s += (texture2D(tDiffuse, uv - vec2(0.0, 3.0 * vv)).rgb + texture2D(tDiffuse, uv + vec2(0.0, 3.0 * vv)).rgb) * 0.0918;
      s += (texture2D(tDiffuse, uv - vec2(0.0, 4.0 * vv)).rgb + texture2D(tDiffuse, uv + vec2(0.0, 4.0 * vv)).rgb) * 0.051;
      return s;
    }
    void main() {
      vec2 d = vUv - 0.5; vec3 col = outp(blurAt(vUv));
      if (ca > 0.0) {
        // colour fringing towards the corners; where it would be under half a pixel it is skipped
        vec2 off = d * dot(d, d) * ca;
        if (length(off) > v * 0.5) { col.r = outp(blurAt(vUv + off)).r; col.b = outp(blurAt(vUv - off)).b; }
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, sat);
      col = (col - 0.5) * contrast + 0.5;
      col += shadowTint * (1.0 - smoothstep(0.0, 0.5, l)) + highTint * smoothstep(0.45, 1.0, l);
      col *= 1.0 - vig * dot(d, d) * 1.7;
      if (grain > 0.0) { float n = fract(sin(dot(vUv * (time + 1.7), vec2(12.9898, 78.233))) * 43758.5453); col += (n - 0.5) * grain; }
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`;
  let bloom = null;
  let grade = null;
  let ssao = null;
  function buildComposer() {
    if (composer) { composer.dispose(); composer = null; }
    tilt = fxaa = bloom = grade = ssao = null;
    if (quality === 'fast') return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const high = quality === 'high';
    // High used 4x multisampling on the main render: SMAA at the end gives the same clean edges for far less
    const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 0 });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1.5));
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    if (high && localStorage.getItem('cf_ao') !== 'off') {
      // soft contact shadows in corners and under objects; see-through things are left out of it
      ssao = new SSAOPass(scene, camera, Math.ceil(w / 2), Math.ceil(h / 2));
      ssao.setSize = ((set) => (sw, sh) => set(Math.ceil(sw / 2), Math.ceil(sh / 2)))(ssao.setSize.bind(ssao));
      ssao.kernelRadius = 0.35; ssao.minDistance = 0.0006; ssao.maxDistance = 0.03;
      const aoRender = ssao.render.bind(ssao);
      // which objects to leave out (see-through ones) is worked out twice a second, not every frame
      let skip = [];
      let skipAt = 0;
      ssao.render = (...args) => {
        const now = performance.now();
        if (now - skipAt > 500) {
          skipAt = now;
          skip = [];
          scene.traverse((o) => {
            const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
            if (o.isSprite || o.isPoints || o === sky || o === roadMirror || o.userData.flat || mats.some((m) => m.transparent)) skip.push(o);
          });
        }
        const hidden = skip.filter((o) => o.visible);
        hidden.forEach((o) => { o.visible = false; });
        aoRender(...args);
        hidden.forEach((o) => { o.visible = true; });
      };
      composer.addPass(ssao);
    }
    // glow first, then the tilt-shift blur; the blur's second half, tone mapping, sRGB output and the
    // colour grade are one full-screen pass (they used to be three)
    bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.3, 0.45, 0.85);
    composer.addPass(bloom);
    const hT = new ShaderPass(HorizontalTiltShiftShader);
    composer.addPass(hT);
    grade = new OutputPass();
    for (const [k, u] of Object.entries(GradeShader.uniforms)) if (k !== 'tDiffuse') grade.uniforms[k] = { value: u.value && u.value.clone ? u.value.clone() : u.value };
    grade.uniforms.v = { value: 1 / 720 };
    grade.uniforms.r = { value: 0.5 };
    grade.material.fragmentShader = GradeOutFrag;
    composer.addPass(grade);
    tilt = [hT, grade];
    if (high) { grade.uniforms.grain.value = 0.035; grade.uniforms.ca.value = 0.012; }
    if (high) composer.addPass(new SMAAPass(w * composer._pixelRatio, h * composer._pixelRatio));
    else { fxaa = new ShaderPass(FXAAShader); composer.addPass(fxaa); }
    applyLook();
    sizePost(w, h);
  }
  let look = { bloom: [0.3, 0.45, 0.85], grade: [1.12, 1.08] };
  let finLook = false; // Finance Bro Edition: a near-monochrome city
  function applyLook() {
    if (bloom) { [bloom.strength, bloom.radius, bloom.threshold] = look.bloom; if (quality !== 'high') bloom.strength *= 0.6; }
    if (grade) { grade.uniforms.sat.value = look.grade[0] * (finLook ? 0.26 : 1); grade.uniforms.contrast.value = look.grade[1] * (finLook ? 1.12 : 1); }
  }
  // Image-based lighting from the city itself: a 360° snapshot from above the board, so shiny things
  // reflect the actual skyline, sky and lights, and ambient light takes on their colours.
  const cubeRT = new THREE.WebGLCubeRenderTarget(light ? 128 : 256, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.1, 220, cubeRT);
  cubeCam.position.set(0, 2.4, 0);
  scene.add(cubeCam);
  let envRT = null;
  function captureEnv() {
    const hidden = [];
    const hide = (o) => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
    dice.forEach(hide);
    for (const pw of pawns.values()) hide(pw.group);
    hide(roadMirror);
    hide(glow);
    cubeCam.update(renderer, scene);
    hidden.forEach((o) => { o.visible = true; });
    const next = pmrem.fromCubemap(cubeRT.texture);
    envNow.tex = next.texture; applyEnv();
    probeFrom(cubeRT);
    if (envRT) envRT.dispose();
    envRT = next;
  }
  function sizePost(w, h) {
    if (!composer) return;
    composer.setSize(w, h);
    const pr = renderer.getPixelRatio();
    if (tilt) {
      // focus band across the middle of the screen, blurring towards the top and bottom edges
      tilt[0].uniforms.h.value = 1.0 / (w * pr);
      tilt[1].uniforms.v.value = 1.0 / (h * pr);
      tilt[0].uniforms.r.value = 0.5;
      tilt[1].uniforms.r.value = camera.aspect < 0.9 ? 0.52 : 0.48;
    }
    if (fxaa) fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    if (ssao) ssao.setSize(w * pr, h * pr);
  }
  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    sizePost(w, h);
  }
  window.addEventListener('resize', resize);
  buildComposer();
  resize();
  goal = overviewPose();
  let last = performance.now();
  let shadowClock = 0;
  // Calm moments (waiting for a turn, nothing on the board moving but distant traffic) are drawn at 30 fps
  // instead of 60: half the graphics work for most of a game. Any movement goes straight back to full rate.
  let calmSkip = false;
  let sanityAt = 0;
  let userActive = 0;
  const lastPos = new THREE.Vector3();
  const lastQuat = new THREE.Quaternion();
  ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { userActive = performance.now(); }, { passive: true }));
  // Flat things (labels, colour bands, name plates, road markings) cast no visible shadow and add nothing to
  // ambient occlusion, but each one is an extra draw in both passes. Find them once (and any added later)
  // and leave them out of those passes. They still render normally.
  const box = new THREE.Box3();
  const sz = new THREE.Vector3();
  let flatScanAt = 0;
  function scanFlat() {
    scene.updateMatrixWorld();
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.flatChecked) return;
      o.userData.flatChecked = true;
      box.setFromObject(o).getSize(sz);
      const area = sz.x * sz.z;
      if (sz.y < 0.03 && area < 4) { o.userData.flat = true; o.castShadow = false; }
    });
  }
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    if (!pickedQuality && quality !== 'fast' && !document.hidden && now > perf.from) {
      perf.frames++; perf.sum += now - last;
      if (perf.frames >= 90) {
        if (perf.sum / perf.frames > 45) {
          quality = quality === 'high' ? 'balanced' : 'fast';
          localStorage.setItem('cf_gfx_auto', quality);
          buildComposer();
        }
        perf.frames = 0; perf.sum = 0; perf.from = now + 2500;
      }
    }
    last = now;
    for (let k = anims.length - 1; k >= 0; k--) {
      const a = anims[k];
      const raw = Math.min(1, (now - a.start) / a.duration);
      a.update(a.ease(raw), raw);
      if (raw >= 1) { anims.splice(k, 1); a.res(); }
    }
    if (goal) moveCamera(dt);
    // the city is alive
    const time = now / 1000;
    for (const c of cars) {
      c.userData.u += c.userData.speed * dt * 4;
      const [x, z, r] = squareRoute(c.userData.R, c.userData.u);
      c.position.set(x, -0.282, z);
      c.rotation.y = -r + (c.userData.speed < 0 ? Math.PI : 0);
    }
    if (walkersOn) for (const w of walkers) {
      const d = w.userData;
      const du = d.speed * dt * 4;
      d.u += du;
      const [x, z, r] = squareRoute(d.R, d.u);
      // one stride every ~0.11 of distance travelled
      d.phase += (Math.abs(du) * 2 * d.R / 0.11) * Math.PI;
      const sw = Math.sin(d.phase);
      w.position.set(x, -0.276 + Math.abs(Math.cos(d.phase)) * 0.008, z);
      w.rotation.y = -r + Math.PI / 2 + (d.speed < 0 ? Math.PI : 0);
      if (d.legL) d.legL.rotation.x = sw * 0.5;
      if (d.legR) d.legR.rotation.x = -sw * 0.5;
      if (d.bag) d.bag.rotation.x = -sw * 0.28;
    }
    wheel.rotation.z = time * 0.25;
    for (const cab of cabins) cab.rotation.z = -wheel.rotation.z; // cabins hang level
    beamPivot.rotation.y = time * 0.8;
    spray.scale.set(1 + Math.sin(time * 6) * 0.08, 1 + Math.sin(time * 4) * 0.1, 1 + Math.sin(time * 6) * 0.08);
    for (const b of boats) { b.position.y = -0.5 + Math.sin(time * 1.2 + b.userData.phase) * 0.06; b.rotation.z = Math.sin(time + b.userData.phase) * 0.06; }
    for (const c of clouds) { c.position.x += c.userData.speed * dt; if (c.position.x > 40) c.position.x = -40; }
    for (const t of tiles) if (t.flag) t.flag.userData.cloth.rotation.y = Math.sin(time * 3 + t.info.x) * 0.3;
    if (holding) dice.forEach((d, k) => {
      const amp = 0.04 + holdPower * 0.14;
      d.position.set(HAND[k].x + Math.sin(time * 40 + k) * amp, HAND[k].y + Math.abs(Math.sin(time * 33 + k * 2)) * amp, HAND[k].z + Math.cos(time * 37 + k) * amp);
      d.rotation.x += dt * (6 + holdPower * 18); d.rotation.y += dt * (5 + holdPower * 14);
    });
    controls.autoRotate = idleSpin;
    controls.autoRotateSpeed = 0.5;
    for (const pw of pawns.values()) {
      if (pw.ring) { pw.ring.material.opacity = 0.45 + Math.sin(now / 300) * 0.35; pw.ring.scale.setScalar(1 + Math.sin(now / 300) * 0.08); }
      pw.token.position.y = pw.active && !pw.busy ? Math.abs(Math.sin(now / 260)) * 0.08 : 0;
      if (pw.kind === 'balloon' || pw.kind === 'ufo') pw.token.rotation.y += dt * 0.8;
    }
    controls.update();
    // never let the camera dip into the board, the buildings or under the road, whatever moved it
    controls.target.y = Math.min(2.5, Math.max(0, controls.target.y));
    const overBoard = Math.abs(camera.position.x) < 7.6 && Math.abs(camera.position.z) < 7.6;
    // past the road the houses and towers begin: the further out, the higher the camera must be
    const reach = Math.max(Math.abs(camera.position.x), Math.abs(camera.position.z));
    const floor = overBoard ? 1.7 : Math.min(9, 1.2 + Math.max(0, reach - 7.6) * 1.45);
    if (camera.position.y < floor) camera.position.y = floor;
    if (camera.position.distanceTo(controls.target) < 2.2) camera.position.copy(controls.target).addScaledVector(camera.position.clone().sub(controls.target).normalize(), 2.2).setY(Math.max(floor, camera.position.y));
    updateFloats(now);
    if (grade) grade.uniforms.time.value = time % 100;
    for (const sp of spinners) sp.obj.rotation[sp.axis] += sp.speed * dt;
    const flash = Math.sin(time * 16) > 0;
    for (const b of blinkers) { b.red.material.emissiveIntensity = flash ? 6 : 0.2; b.blue.material.emissiveIntensity = flash ? 0.2 : 6; }
    if (target && target.ring.visible && !target.tablets.every((m) => m.userData.gone)) { target.ring.rotation.y = time * 0.8; target.ring.material.opacity = 0.6 + Math.sin(time * 5) * 0.25; }
    for (const t of trucks) t.lights.forEach((l) => { l.visible = nightness > 0.2; });
    if (now - flatScanAt > 1500) { flatScanAt = now; scanFlat(); }
    scene.traverse(classifyEnv);
    // Follow camera sanity: when nothing is moving and you're not steering, it must be looking at the
    // board and able to see whoever is playing. If not, glide back to their piece.
    if (now - sanityAt > 500) {
      sanityAt = now;
      const act = [...pawns.values()].find((pw) => pw.active && pw.group.visible);
      if (followOn() && !goal && !anims.length && !holding && act && !act.busy && now - userActive > 2500) {
        const tg = controls.target;
        const ndc = act.group.position.clone().setY(TILE_H + 0.3).project(camera);
        const offBoard = Math.abs(tg.x) > 5.6 || Math.abs(tg.z) > 5.6;
        const unseen = ndc.z > 1 || Math.abs(ndc.x) > 0.85 || ndc.y < -0.6 || ndc.y > 0.85;
        if (offBoard || unseen) goal = tilePose(act.pos);
      }
    }
    const camMoved = lastPos.distanceToSquared(camera.position) > 1e-10 || Math.abs(lastQuat.dot(camera.quaternion)) < 0.999999999;
    lastPos.copy(camera.position);
    lastQuat.copy(camera.quaternion);
    const calm = !anims.length && !goal && !holding && !idleSpin && !camMoved && now - userActive > 1500 && !blinkers.length && !spinners.length;
    calmSkip = calm ? !calmSkip : false;
    if (calmSkip) return;
    shadowClock += dt;
    // while things move, shadows follow at ~30 a second (a one-frame lag nobody can see); 4x a second otherwise
    if (shadowClock > (anims.length || holding ? 0.03 : 0.25)) { renderer.shadowMap.needsUpdate = true; shadowClock = 0; }
    if (composer) composer.render(dt); else renderer.render(scene, camera);
  });

  // ---------- real 3D models (Kenney city & racing kits, MIT licence: see models/*/LICENSE.md) ----------
  const trucks = [];
  const headMat = glowMat('#fff6dd', 1.2);
  const tailMat = glowMat('#ff2a2a', 0.9);
  const beamMat = new THREE.MeshBasicMaterial({ color: '#fff1c8', transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beamGeo = new THREE.ConeGeometry(0.22, 0.75, 16, 1, true).rotateZ(Math.PI / 2);
  // Loaded in the background; until they arrive (or if they can't), the built-in shapes stand in.
  let houseModels = null;
  const MODEL_FILES = {
    houseA: 'city/building-small-a', houseB: 'city/building-small-b', houseC: 'city/building-small-c', houseD: 'city/building-small-d',
    garage: 'city/building-garage', trees: 'city/grass-trees', treesTall: 'city/grass-trees-tall',
    truckR: 'racing/vehicle-truck-red', truckG: 'racing/vehicle-truck-green', truckY: 'racing/vehicle-truck-yellow', truckP: 'racing/vehicle-truck-purple',
  };
  const loaded = {};
  const gltfLoader = new GLTFLoader();
  let heliModel = null;
  gltfLoader.load('/tycoon/models/pieces/helicopter.glb', (gl) => { heliModel = gl.scene; });
  // One mesh per city model: bake its transform and centre it on its footprint, base at y = 0.
  function bakedMesh(root) {
    root.updateMatrixWorld(true);
    let mesh = null;
    root.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    mesh.material.userData.keep = true;
    return { geo, mat: mesh.material, size: bb.getSize(new THREE.Vector3()) };
  }
  function makeModelHouse(k, i) {
    const kinds = ['houseA', 'houseD', 'houseA', 'houseD'];
    const m = houseModels[kinds[(k + i) % kinds.length]];
    const mesh = new THREE.Mesh(m.geo, m.mat);
    mesh.scale.setScalar(0.36);
    mesh.rotation.y = Math.PI; // front door towards the street
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.sharedGeo = true;
    const g = new THREE.Group();
    g.add(mesh);
    return g;
  }
  function upgradeCity() {
    if (!loaded.houseA) return;
    houseModels = {};
    for (const k of ['houseA', 'houseB', 'houseC', 'houseD', 'garage', 'trees', 'treesTall']) if (loaded[k]) houseModels[k] = bakedMesh(loaded[k]);
    // owned streets get the real houses
    tiles.forEach((t, i) => { if (t.bcount > 0 && t.bcount < 5) { const n = t.bcount; const color = t.bkey.split('|')[1]; t.bkey = null; setBuildings(i, n, color); } });
    // a neighbourhood between the ring road and the skyline, replacing the ring of round trees
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let k = 0; k < 40; k++) { trunks.setMatrixAt(k, hide); leaves.setMatrixAt(k * 2, hide); leaves.setMatrixAt(k * 2 + 1, hide); }
    trunks.instanceMatrix.needsUpdate = true; leaves.instanceMatrix.needsUpdate = true;
    const plan = { houseA: [], houseB: [], houseC: [], houseD: [], garage: [], trees: [], treesTall: [] };
    const cycle = ['houseA', 'trees', 'houseB', 'houseD', 'treesTall', 'houseC', 'garage', 'houseA', 'trees', 'houseD'];
    for (let k = 0; k < 40; k++) {
      const side = Math.floor(k / 10);
      const t = -7 + (k % 10) * 1.55;
      const [x, z] = [[t, 7.75], [-7.75, t], [t, -7.75], [7.75, t]][side];
      const kind = cycle[(k * 7 + side * 3) % cycle.length];
      if (!houseModels[kind]) continue;
      plan[kind].push({ x, z, rot: [Math.PI, Math.PI / 2, 0, -Math.PI / 2][side] });
    }
    const m4b = new THREE.Matrix4();
    for (const [kind, spots] of Object.entries(plan)) {
      if (!spots.length) continue;
      const m = houseModels[kind];
      const inst = new THREE.InstancedMesh(m.geo, m.mat, spots.length);
      inst.castShadow = true; inst.receiveShadow = true;
      const scale = kind.startsWith('trees') ? 1.35 : 1.15;
      spots.forEach((sp, k) => {
        m4b.compose(new THREE.Vector3(sp.x, -0.3, sp.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), sp.rot), new THREE.Vector3(scale, scale, scale));
        inst.setMatrixAt(k, m4b);
      });
      scene.add(inst);
    }
    // trucks instead of the toy cars on the ring road
    const truckKinds = ['truckR', 'truckY', 'truckG', 'truckP'].filter((k) => loaded[k]);
    if (truckKinds.length) cars.forEach((c, k) => {
      c.children.forEach((ch) => { ch.visible = false; });
      const truck = loaded[truckKinds[k % truckKinds.length]].clone();
      truck.scale.setScalar(0.19);
      truck.rotation.y = Math.PI / 2;
      truck.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material.userData.keep = true; } });
      c.add(truck);
      // headlights at the front (+x), tail lights at the back, and a beam on the road at night
      const lights = [];
      for (const z of [-0.075, 0.075]) {
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.04), headMat); head.position.set(0.27, 0.07, z);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.04), tailMat); tail.position.set(-0.27, 0.08, z);
        c.add(head, tail);
      }
      const cone = new THREE.Mesh(beamGeo, beamMat); cone.position.set(0.62, 0.02, 0);
      c.add(cone); lights.push(cone);
      trucks.push({ c, lights });
    });
    captureEnv();
  }
  Promise.all(Object.entries(MODEL_FILES).map(([name, file]) => new Promise((res) => {
    gltfLoader.load(`/tycoon/models/${file}.glb`, (g) => { loaded[name] = g.scene; res(); }, undefined, () => res());
  }))).then(upgradeCity).catch((e) => console.warn('models', e));

  function reset() {
    for (const pw of pawns.values()) { scene.remove(pw.group); disposeTree(pw.group); }
    pawns.clear();
    tiles.forEach((t, i) => { setOwner(i, null, false); setBuildings(i, 0, null); t.bkey = null; t.bcount = 0; });
    dice.forEach((d) => { d.visible = false; });
  }

  return {
    build,
    reset,
    resize,
    flash,
    float,
    rollDice,
    walk,
    jump,
    overview,
    focusTile,
    sleep,
    setIdle(on) {
      idleSpin = on;
      if (on) goal = { pos: new THREE.Vector3(0, 9, 17), target: new THREE.Vector3(0, 0.5, 0) };
    },
    get camMode() { return camMode; },
    setEdition(ed) {
      walkersOn = ed === 'finance';
      finLook = walkersOn;
      if (walkersOn) spawnWalkers();
      walkers.forEach((w) => { w.visible = walkersOn && !(popMeshes.size && w.userData.R < 6); });
      cars.forEach((c) => { c.visible = !walkersOn; });
      if (walkersOn) loadFinCity();
      finCity.visible = walkersOn;
      towers.visible = !walkersOn;
      applyLook();
      renderer.shadowMap.needsUpdate = true;
    },
    get quality() { return quality; },
    setQuality(q) { quality = q; pickedQuality = true; localStorage.setItem('cf_gfx', q); localStorage.removeItem('cf_gfx_auto'); buildComposer(); },
    setCamMode(m) { camMode = m; localStorage.setItem('cf_cam', m); goal = m === 'top' ? topPose() : m === 'follow' ? goal : null; if (m !== 'free') overview(); },
    get follow() { return camMode === 'follow'; },
    focusPlayer(pid) { const pw = pawns.get(pid); if (pw) focusTile(pw.pos, true); },
    holdDice,
    setHoldPower,
    setTime(mode) {
      if (!SKIES[mode]) mode = 'day';
      const L = {
        day: { fog: '#cfe3f0', sun: '#fff2dc', si: 2.8, hemi: 0.4, sky: '#cfeaff', glow: 0, sea: '#2a7fa8', exp: 0.82, elev: 48, az: 140, env: 0.3, night: 0,
          turb: 3.5, ray: 1.1, bloom: [0.25, 0.4, 1.05], grade: [1.12, 1.12] },
        sunset: { fog: '#e8a27a', sun: '#ff9a52', si: 2.6, hemi: 0.32, sky: '#ffb38a', glow: 0.5, sea: '#2a5f8a', exp: 0.85, elev: 9, az: 248, env: 0.4, night: 0.45,
          turb: 8, ray: 3.2, bloom: [0.45, 0.5, 1.0], grade: [1.18, 1.14] },
        night: { fog: '#0d1430', sun: '#9fb4ff', si: 0.6, hemi: 0.2, sky: '#4a5fa8', glow: 0.9, sea: '#0b2a4a', exp: 1.0, elev: 55, az: 200, env: 0.45, night: 1,
          turb: 2, ray: 0.5, bloom: [0.7, 0.45, 1.0], grade: [1.15, 1.16] },
      }[mode];
      nightness = L.night;
      // the sky: atmosphere by day/sunset, stars at night
      sky.visible = mode !== 'night';
      scene.background = mode === 'night' ? skyTexture('night') : skyRT.texture;
      stars.material.opacity = mode === 'night' ? 0.9 : 0;
      const phi = THREE.MathUtils.degToRad(90 - L.elev);
      const theta = THREE.MathUtils.degToRad(L.az);
      const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
      sky.material.uniforms.sunPosition.value.copy(sunDir);
      sky.material.uniforms.turbidity.value = L.turb;
      sky.material.uniforms.rayleigh.value = L.ray;
      if (mode !== 'night') skyCam.update(renderer, skyScene);
      // the sun (or moon) light and its shadows; a low sun is lifted a little so shadows stay readable
      const lightDir = sunDir.clone(); if (lightDir.y < 0.3) { lightDir.y = 0.3; lightDir.normalize(); }
      sun.position.copy(lightDir.multiplyScalar(22));
      sun.color.set(L.sun); sun.intensity = L.si;
      scene.fog.color.set(L.fog);
      hemi.intensity = L.hemi; hemi.color.set(L.sky);
      towerMat.emissiveIntensity = L.glow;
      seaMat.color.set(L.sea);
      renderer.toneMappingExposure = L.exp;
      envNow.intensity = L.env; applyEnv();
      beam.material.opacity = mode === 'night' ? 0.35 : mode === 'sunset' ? 0.22 : 0.12;
      // everything that glows: lamps, headlights, hotel windows, pools of light on the road
      for (const m of glowMats) m.emissiveIntensity = m.userData.base * (0.3 + nightness * 5);
      for (const m of poolMats) m.opacity = nightness > 0.6 ? 0.32 : 0;
      beamMat.opacity = nightness > 0.6 ? 0.1 : 0;
      // fully faded things are not drawn at all (they used to be drawn invisibly, every frame)
      for (const m of [...poolMats, beamMat, stars.material]) m.visible = m.opacity > 0.001;
      scene.traverse((o) => { if (o.material && o.material.userData && o.material.userData.windows) o.material.emissiveIntensity = nightness * 1.1; });
      look = { bloom: L.bloom, grade: L.grade };
      applyLook();
      captureEnv();
      localStorage.setItem('cf_time', mode);
    },
    sync(v, meId, nameOf, pieceOf) {
      const kindFor = (id, idx) => (pieceOf && pieceOf(id)) || TOKEN_KINDS[idx % TOKEN_KINDS.length];
      setBoard(v);
      syncPawns(v.players, meId, nameOf, kindFor);
      v.board.forEach((sp, i) => {
        if (!['prop', 'transit', 'utility'].includes(sp.type)) return;
        const idx = v.players.findIndex((p) => p.id === v.owner[i]);
        const o = v.owner[i] && idx >= 0 ? v.players[idx] : null;
        setOwner(i, o ? { id: o.id, color: o.color, name: nameOf(o.id), emoji: TOKEN_EMOJI[kindFor(o.id, idx)] } : null, !!v.mortgaged[i]);
        if (sp.type === 'prop') setBuildings(i, v.houses[i] || 0, o ? o.color : '#888');
      });
      for (const [id, pw] of pawns) {
        pw.active = !v.over && v.turn && v.turn.pid === id;
        // name tags only for whoever is playing and for you: the coloured bases and the player bar say the rest
        pw.showTag = pw.active || id === meId;
      }
      layoutPawns(v.players);
    },
    hideDice,
    setPayday(n) { payday = n; },
    showTarget,
    hideTarget,
    passStep,
    frameForCard,
    cashFlow,
    flyTo,
    arrest,
    showDice(values, i) {
      if (!values) return;
      if (i != null) placeDiceFor(i);
      dice.forEach((d, k) => {
        const [x, z] = FACE_UP[values[k]];
        d.rotation.order = 'YXZ';
        d.rotation.set(x, k * 0.5 - 0.25, z);
        d.position.copy(DICE_REST[k]);
        d.visible = true;
      });
    },
  };
}
