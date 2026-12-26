// The 6ix Tycoon 3D world: Toronto by the lake around the board, original game pieces, dice,
// buildings that rise on owned streets, a cinematic follow camera and the animation engine.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const TILE_H = 0.16;
const FONT = 'Montserrat, system-ui, sans-serif';
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

export const TOKEN_KINDS = ['balloon', 'rocket', 'racquet', 'crown', 'sailboat', 'diamond', 'ufo', 'icecream'];
export const TOKEN_EMOJI = { balloon: '🎈', rocket: '🚀', racquet: '🎾', crown: '👑', sailboat: '⛵', diamond: '💎', ufo: '🛸', icecream: '🍦' };

// Position, size and facing of each of the 32 spaces. Text faces whoever sits on that side.
export function tileInfo(i) {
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

function labelSprite(text, color, isMe) {
  const tex = canvasTex(360, 96, (g) => {
    g.font = `700 44px ${FONT}`;
    const w = Math.min(340, g.measureText(text).width + 52);
    g.fillStyle = isMe ? '#ffffff' : 'rgba(20,24,48,.85)';
    g.beginPath(); g.roundRect((360 - w) / 2, 10, w, 70, 35); g.fill();
    g.lineWidth = 7; g.strokeStyle = color; g.stroke();
    g.fillStyle = isMe ? '#1f2440' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 180, 47);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  // smaller on phones so name tags don't crowd the board
  const k = Math.min(window.innerWidth, window.innerHeight) < 600 ? 0.78 : 1;
  sp.scale.set(1.2 * k, 0.32 * k, 1);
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
function makeToken(kind, color) {
  const g = buildToken(kind, color);
  g.traverse((m) => {
    if (!m.isMesh || (m.material && m.material.transparent)) return;
    const c = m.material.color;
    m.material = c && c.r + c.g + c.b < 1.2 ? PEWTER_DARK : PEWTER;
  });
  // the base: pewter plinth with an enamel band in the player's colour
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.235, 0.035, 32), new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.1, emissive: color, emissiveIntensity: 0.15 }));
  band.position.y = 0.035;
  band.castShadow = true;
  g.add(band);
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
  const renderer = new THREE.WebGLRenderer({ antialias: !light, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, light ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  scene.environment = envTex;
  scene.environmentIntensity = 0.55;
  scene.background = skyTexture();
  scene.fog = new THREE.Fog('#cdeeff', 30, 70);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  camera.position.set(0, 14, 13);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.minDistance = 3;
  controls.maxDistance = 52;
  controls.enablePan = false;

  const hemi = new THREE.HemisphereLight('#cfeaff', '#7a6a4f', 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1d6', 3.0);
  sun.position.set(8, 15, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(light ? 1024 : 2048, light ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50 });
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  const m4 = new THREE.Matrix4();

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
  ring(5.15, 5.7, -0.295, walkMat);
  ring(5.7, 7.0, -0.297, std('#3e424d', { roughness: 0.9, metalness: 0 }));
  ring(7.0, 7.5, -0.295, walkMat);
  const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.01, 0.05), std('#f6f0d8'), 80);
  let di = 0;
  for (let side = 0; side < 4; side++) for (let k = 0; k < 20; k++) {
    const t = -6.3 + k * 0.66;
    const [x, z, r] = [[t, 6.35, 0], [-6.35, t, Math.PI / 2], [t, -6.35, 0], [6.35, t, Math.PI / 2]][side];
    m4.makeRotationY(r).setPosition(x, -0.288, z);
    dash.setMatrixAt(di++, m4);
  }
  scene.add(dash);

  const slab = new THREE.Mesh(new RoundedBoxGeometry(10.3, 0.34, 10.3, 3, 0.08), std('#f7f4ee', { roughness: 0.6, metalness: 0 }));
  slab.position.y = -0.17; slab.receiveShadow = true; slab.castShadow = true;
  scene.add(slab);
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 7.0), new THREE.MeshStandardMaterial({ map: plazaTexture(renderer), roughness: 0.9 }));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.004; plaza.receiveShadow = true;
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
    const y = inside ? 0.004 : -0.3;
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
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.3, 14), concrete);
  sky.position.y = 8.3;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 3.2, 8), std('#c8c2b8'));
  mast.position.y = 10.4;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), std('#ff3b3b', { emissive: '#ff2020', emissiveIntensity: 1.2 }));
  tip.position.y = 12.05;
  cn.add(shaft, pod, podGlass, sky, mast, tip);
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
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.3, 0.62), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.3 }));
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
    lbl.position.y = 1.05;
    g.add(lbl);
    let ringMesh = null;
    if (isMe) {
      ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.35, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }));
      ringMesh.position.y = 0.012;
      g.add(ringMesh);
    }
    scene.add(g);
    return { group: g, token, ring: ringMesh, kind };
  }
  // Pieces stand on the outer half of a tile so the street name stays readable.
  const OUT = [[0, 1], [-1, 0], [0, -1], [1, 0]];
  function slotPos(i, slot, count) {
    const t = tileInfo(i);
    const shift = t.corner ? 0 : 0.36;
    const cx = t.x + OUT[t.side][0] * shift;
    const cz = t.z + OUT[t.side][1] * shift;
    if (count <= 1) return new THREE.Vector3(cx, TILE_H, cz);
    const ang = (slot / count) * Math.PI * 2 + Math.PI / 4;
    const r = t.corner ? 0.4 : 0.24;
    return new THREE.Vector3(cx + Math.cos(ang) * r, TILE_H, cz + Math.sin(ang) * r * (t.corner ? 1 : 0.6));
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
      pw.pos = p.pos;
      const from = pw.group.position.clone();
      if (from.distanceTo(target) > 0.01) animate(280, (e) => pw.group.position.lerpVectors(from, target, e));
      pw.group.rotation.y = tileInfo(p.pos).rot;
    }
  }
  function syncPawns(players, meId, nameOf) {
    players.forEach((p, idx) => {
      if (pawns.has(p.id)) return;
      const pw = makePawn(TOKEN_KINDS[idx % TOKEN_KINDS.length], p.color, nameOf(p.id), p.id === meId);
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
  function tilePose(i) {
    const t = tileInfo(i);
    const out = new THREE.Vector3(t.x, 0, t.z).normalize();
    const portrait = camera.aspect < 0.9;
    const back = portrait ? 5.0 : 3.6;
    const lead = portrait ? 0.25 : 0.5;
    const along = new THREE.Vector3(-out.z, 0, out.x).multiplyScalar(portrait ? 0 : 0.9);
    return {
      pos: new THREE.Vector3(t.x + out.x * back + along.x, portrait ? 6.4 : 3.0, t.z + out.z * back + along.z),
      target: new THREE.Vector3(t.x + out.x * lead, 0.3, t.z + out.z * lead),
    };
  }
  const topPose = () => {
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const dist = Math.max(6.0 / Math.tan(hHalf), 6.0 / Math.tan(vHalf));
    return { pos: new THREE.Vector3(0, dist, 0.01), target: new THREE.Vector3(0, 0, 0) };
  };
  controls.addEventListener('start', () => { goal = null; idleSpin = false; });
  const overview = () => { goal = camMode === 'top' ? topPose() : overviewPose(); };
  const followOn = () => camMode === 'follow';
  const focusTile = (i, force) => { if (followOn() || force) goal = tilePose(i); };
  // The dice are thrown where the player is (like the real thing), not in the middle of the board.
  const sideNormal = (t) => (t.corner ? new THREE.Vector3(t.x, 0, t.z).normalize() : new THREE.Vector3(...[[0, 0, 1], [-1, 0, 0], [0, 0, -1], [1, 0, 0]][t.side]));
  let throwFrom = 0;
  const focusDice = (i = throwFrom) => {
    if (!followOn()) return;
    const a = tileInfo(i);
    const b = tileInfo((i + 1) % 32);
    const mid = new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    const out = sideNormal(a.corner ? b : a);
    const portrait = camera.aspect < 0.9;
    goal = {
      pos: mid.clone().addScaledVector(out, portrait ? 5.4 : 3.9).setY(portrait ? 6.6 : 3.4),
      target: mid.clone().addScaledVector(out, 0.15).setY(0.3),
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
    const b = tileInfo((i + 1) % 32);
    const outB = sideNormal(b);
    const tanB = new THREE.Vector3(-outB.z, 0, outB.x);
    const spread = b.corner ? 0.36 : 0.25;
    DICE_REST[0].set(b.x, 0, b.z).addScaledVector(tanB, -spread).addScaledVector(outB, rand(-0.2, 0.05)).setY(TILE_H + 0.23);
    DICE_REST[1].set(b.x, 0, b.z).addScaledVector(tanB, spread).addScaledVector(outB, rand(0.05, 0.3)).setY(TILE_H + 0.23);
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
  const hopTo = (pw, i) => {
    const from = pw.group.position.clone();
    const to = slotPos(i, 0, 1);
    const fromRot = pw.group.rotation.y;
    let toRot = tileInfo(i).rot;
    while (toRot - fromRot > Math.PI) toRot -= Math.PI * 2;
    while (fromRot - toRot > Math.PI) toRot += Math.PI * 2;
    return animate(360, (e) => {
      pw.group.position.lerpVectors(from, to, e);
      pw.group.position.y = TILE_H + Math.sin(e * Math.PI) * 0.6;
      pw.group.rotation.y = fromRot + (toRot - fromRot) * e;
      const sq = 1 + Math.sin(e * Math.PI) * 0.14;
      pw.token.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    }, (x) => x).then(() => { pw.token.scale.set(1, 1, 1); pw.pos = i; });
  };
  async function walk(pid, from, steps, dir = 1, onStep) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    let pos = from;
    for (let k = 0; k < steps; k++) {
      pos = (pos + dir + 32) % 32;
      focusTile(pos);
      // eslint-disable-next-line no-await-in-loop
      await hopTo(pw, pos);
      if (onStep) onStep(k + 1, steps, pos);
      if (pos === 0 && dir > 0) float(pid, '+$200', '#3ecf8e');
    }
    pw.busy = false;
    return pos;
  }
  async function jump(pid, to) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    const from = pw.group.position.clone();
    const end = slotPos(to, 0, 1);
    focusTile(to);
    await animate(1000, (e) => {
      pw.group.position.lerpVectors(from, end, e);
      pw.group.position.y = TILE_H + Math.sin(e * Math.PI) * 2.8;
      pw.token.rotation.y = e * Math.PI * 4;
    });
    pw.token.rotation.y = 0;
    pw.pos = to;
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
  let quality = localStorage.getItem('cf_gfx') || (light ? 'balanced' : 'high');
  let composer = null;
  let tilt = null;
  let fxaa = null;
  function buildComposer() {
    if (composer) { composer.dispose(); composer = null; }
    tilt = fxaa = null;
    if (quality === 'fast') return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 0 });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    const hT = new ShaderPass(HorizontalTiltShiftShader);
    const vT = new ShaderPass(VerticalTiltShiftShader);
    composer.addPass(hT);
    composer.addPass(vT);
    tilt = [hT, vT];
    if (quality === 'high') composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.35, 0.95));
    const vig = new ShaderPass(VignetteShader);
    vig.uniforms.offset.value = 0.95;
    vig.uniforms.darkness.value = 1.05;
    composer.addPass(vig);
    composer.addPass(new OutputPass());
    if (quality !== 'high') { fxaa = new ShaderPass(FXAAShader); composer.addPass(fxaa); }
    sizePost(w, h);
  }
  function sizePost(w, h) {
    if (!composer) return;
    composer.setSize(w, h);
    const pr = renderer.getPixelRatio();
    if (tilt) {
      // focus band across the middle of the screen, blurring towards the top and bottom edges
      tilt[0].uniforms.h.value = 1.5 / (w * pr);
      tilt[1].uniforms.v.value = 1.5 / (h * pr);
      tilt[0].uniforms.r.value = 0.5;
      tilt[1].uniforms.r.value = camera.aspect < 0.9 ? 0.52 : 0.48;
    }
    if (fxaa) fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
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
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (let k = anims.length - 1; k >= 0; k--) {
      const a = anims[k];
      const raw = Math.min(1, (now - a.start) / a.duration);
      a.update(a.ease(raw), raw);
      if (raw >= 1) { anims.splice(k, 1); a.res(); }
    }
    if (goal) {
      const f = 1 - Math.exp(-dt * 3.2);
      camera.position.lerp(goal.pos, f);
      controls.target.lerp(goal.target, f);
      if (camera.position.distanceTo(goal.pos) < 0.02) goal = null;
    }
    // the city is alive
    const time = now / 1000;
    for (const c of cars) {
      c.userData.u += c.userData.speed * dt * 4;
      const [x, z, r] = squareRoute(c.userData.R, c.userData.u);
      c.position.set(x, -0.3, z);
      c.rotation.y = -r + (c.userData.speed < 0 ? Math.PI : 0);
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
    updateFloats(now);
    if (composer) composer.render(dt); else renderer.render(scene, camera);
  });

  // ---------- real 3D models (Kenney city & racing kits, MIT licence: see models/*/LICENSE.md) ----------
  // Loaded in the background; until they arrive (or if they can't), the built-in shapes stand in.
  let houseModels = null;
  const MODEL_FILES = {
    houseA: 'city/building-small-a', houseB: 'city/building-small-b', houseC: 'city/building-small-c', houseD: 'city/building-small-d',
    garage: 'city/building-garage', trees: 'city/grass-trees', treesTall: 'city/grass-trees-tall',
    truckR: 'racing/vehicle-truck-red', truckG: 'racing/vehicle-truck-green', truckY: 'racing/vehicle-truck-yellow', truckP: 'racing/vehicle-truck-purple',
  };
  const loaded = {};
  const gltfLoader = new GLTFLoader();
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
    const trucks = ['truckR', 'truckY', 'truckG', 'truckP'].filter((k) => loaded[k]);
    if (trucks.length) cars.forEach((c, k) => {
      c.children.forEach((ch) => { ch.visible = false; });
      const truck = loaded[trucks[k % trucks.length]].clone();
      truck.scale.setScalar(0.19);
      truck.rotation.y = Math.PI / 2;
      truck.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material.userData.keep = true; } });
      c.add(truck);
    });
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
    get quality() { return quality; },
    setQuality(q) { quality = q; localStorage.setItem('cf_gfx', q); buildComposer(); },
    setCamMode(m) { camMode = m; localStorage.setItem('cf_cam', m); goal = m === 'top' ? topPose() : m === 'follow' ? goal : null; if (m !== 'free') overview(); },
    get follow() { return camMode === 'follow'; },
    focusPlayer(pid) { const pw = pawns.get(pid); if (pw) focusTile(pw.pos, true); },
    holdDice,
    setHoldPower,
    setTime(mode) {
      if (!SKIES[mode]) mode = 'day';
      scene.background = skyTexture(mode);
      const L = {
        day: { fog: '#d6ecf7', sun: '#fff1d6', si: 2.7, hemi: 0.85, sky: '#cfeaff', glow: 0, sea: '#2a7fa8', exp: 1.0, sunPos: [8, 15, 7], env: 0.55 },
        sunset: { fog: '#ffc49a', sun: '#ffab6b', si: 2.1, hemi: 0.6, sky: '#ffb38a', glow: 0.5, sea: '#2a5f8a', exp: 1.0, sunPos: [14, 5, 4], env: 0.4 },
        night: { fog: '#18234d', sun: '#b5c5ff', si: 1.0, hemi: 0.5, sky: '#6a7fc8', glow: 1.3, sea: '#0f3a63', exp: 1.2, sunPos: [-6, 12, -4], env: 0.2 },
      }[mode];
      scene.fog.color.set(L.fog);
      sun.color.set(L.sun); sun.intensity = L.si; sun.position.set(...L.sunPos);
      hemi.intensity = L.hemi; hemi.color.set(L.sky);
      towerMat.emissiveIntensity = L.glow;
      seaMat.color.set(L.sea);
      renderer.toneMappingExposure = L.exp;
      scene.environmentIntensity = L.env;
      beam.material.opacity = mode === 'night' ? 0.35 : mode === 'sunset' ? 0.22 : 0.12;
      localStorage.setItem('cf_time', mode);
    },
    sync(v, meId, nameOf) {
      syncPawns(v.players, meId, nameOf);
      v.board.forEach((sp, i) => {
        if (!['prop', 'transit', 'utility'].includes(sp.type)) return;
        const idx = v.players.findIndex((p) => p.id === v.owner[i]);
        const o = v.owner[i] && idx >= 0 ? v.players[idx] : null;
        setOwner(i, o ? { id: o.id, color: o.color, name: nameOf(o.id), emoji: TOKEN_EMOJI[TOKEN_KINDS[idx % TOKEN_KINDS.length]] } : null, !!v.mortgaged[i]);
        if (sp.type === 'prop') setBuildings(i, v.houses[i] || 0, o ? o.color : '#888');
      });
      for (const [id, pw] of pawns) pw.active = !v.over && v.turn && v.turn.pid === id;
      layoutPawns(v.players);
    },
    hideDice,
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
