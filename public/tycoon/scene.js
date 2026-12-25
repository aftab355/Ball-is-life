// Tycoon Town 3D board: tiles, pawns, dice, buildings, camera work and animations.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TILE_H = 0.14;
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const W = info.corner ? 360 : 256;
  const H = 360;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = info.corner ? '#efe6cf' : '#f6f1e4';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2b2b2b'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
  g.fillStyle = '#1c1c22';
  g.textAlign = 'center';
  let y = 40;
  if (sp.color) {
    g.fillStyle = sp.color; g.fillRect(4, 4, W - 8, 82);
    g.strokeStyle = '#2b2b2b'; g.beginPath(); g.moveTo(4, 86); g.lineTo(W - 4, 86); g.stroke();
    y = 130;
  } else {
    g.font = `${info.corner ? 120 : 84}px ${EMOJI_FONT}`;
    g.fillText(sp.icon || '', W / 2, info.corner ? 175 : 125);
    y = info.corner ? 250 : 175;
  }
  g.fillStyle = '#1c1c22';
  g.font = `800 ${info.corner ? 44 : 34}px system-ui, sans-serif`;
  const lines = wrapText(g, sp.name.toUpperCase(), W - 30);
  lines.forEach((l, k) => g.fillText(l, W / 2, y + k * 38));
  if (sp.price) {
    g.font = '700 30px system-ui, sans-serif';
    g.fillStyle = '#3a3a3a';
    g.fillText(`$${sp.price}`, W / 2, H - 26);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function centerTexture(renderer) {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 60, S / 2, S / 2, S * 0.7);
  grad.addColorStop(0, '#2a6b4f'); grad.addColorStop(1, '#173f30');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  g.save();
  g.translate(S / 2, S / 2); g.rotate(-Math.PI / 4);
  g.fillStyle = '#c0392b';
  g.fillRect(-380, -95, 760, 190);
  g.strokeStyle = '#fff'; g.lineWidth = 10; g.strokeRect(-380, -95, 760, 190);
  g.fillStyle = '#fff'; g.textAlign = 'center';
  g.font = '900 120px Georgia, serif';
  g.fillText('TYCOON', 0, -2);
  g.font = '700 58px Georgia, serif';
  g.fillText('T O W N', 0, 70);
  g.restore();
  g.fillStyle = 'rgba(255,255,255,.18)'; g.font = '600 34px system-ui'; g.textAlign = 'center';
  g.fillText('🎁 SURPRISE CARDS', S * 0.27, S * 0.78);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function dieFace(n) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#fbfbf7'; g.fillRect(0, 0, S, S);
  g.fillStyle = '#c0392b';
  const p = { 1: [[0.5, 0.5]], 2: [[0.25, 0.25], [0.75, 0.75]], 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
    4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]], 5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
    6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]] }[n];
  for (const [x, y] of p) { g.beginPath(); g.arc(x * S, y * S, S * 0.09, 0, Math.PI * 2); g.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Box face order is +x, -x, +y, -y, +z, -z. Opposite faces add up to 7.
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_UP = { 1: [0, 0], 6: [Math.PI, 0], 2: [-Math.PI / 2, 0], 5: [Math.PI / 2, 0], 3: [0, Math.PI / 2], 4: [0, -Math.PI / 2] };

function labelSprite(text, color, isMe) {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 84;
  const g = c.getContext('2d');
  g.font = '800 40px system-ui, sans-serif';
  const w = Math.min(300, g.measureText(text).width + 44);
  g.fillStyle = isMe ? '#ffffff' : 'rgba(10,12,24,.82)';
  g.beginPath(); g.roundRect((320 - w) / 2, 8, w, 64, 32); g.fill();
  g.lineWidth = 6; g.strokeStyle = color; g.stroke();
  g.fillStyle = isMe ? '#111' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 160, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(1.25, 0.33, 1);
  sp.renderOrder = 10;
  return sp;
}

export function createScene(container, overlay, { onTileClick } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d1322');
  scene.fog = new THREE.Fog('#0d1322', 24, 48);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  camera.position.set(0, 14, 13);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minDistance = 3.5;
  controls.maxDistance = 48;
  controls.enablePan = false;

  scene.add(new THREE.HemisphereLight('#dfe9ff', '#3b2a1c', 1.4));
  const sun = new THREE.DirectionalLight('#fff3dd', 2.6);
  sun.position.set(7, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  // Table and board slab
  const table = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: '#3a2a1f', roughness: 0.9 }));
  table.rotation.x = -Math.PI / 2; table.position.y = -0.32; table.receiveShadow = true;
  scene.add(table);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(10.3, 0.3, 10.3), new THREE.MeshStandardMaterial({ color: '#16241c', roughness: 0.7 }));
  slab.position.y = -0.15; slab.receiveShadow = true; slab.castShadow = true;
  scene.add(slab);
  const center = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 7.0), new THREE.MeshStandardMaterial({ map: centerTexture(renderer), roughness: 0.85 }));
  center.rotation.x = -Math.PI / 2; center.position.y = 0.002; center.receiveShadow = true;
  scene.add(center);

  // A little skyline in the middle of town
  const skyline = new THREE.Group();
  const bColors = ['#d9dde8', '#c7cfe3', '#e7d9c7', '#b8c6d9', '#d8c3e0'];
  const winMat = new THREE.MeshStandardMaterial({ color: '#ffe8a3', emissive: '#ffcf5c', emissiveIntensity: 0.6 });
  for (let k = 0; k < 14; k++) {
    const h = 0.22 + Math.random() * 0.55;
    const w = 0.26 + Math.random() * 0.22;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshStandardMaterial({ color: bColors[k % bColors.length], roughness: 0.6 }));
    const ang = (k / 14) * Math.PI * 2;
    const r = 0.45 + (k % 3) * 0.32;
    b.position.set(Math.cos(ang) * r + 1.5, h / 2, Math.sin(ang) * r - 1.5);
    b.castShadow = true; b.receiveShadow = true;
    const win = new THREE.Mesh(new THREE.BoxGeometry(w * 1.01, h * 0.08, w * 1.01), winMat);
    for (let f = 0.25; f < 0.9; f += 0.22) { const wm = win.clone(); wm.position.y = h * f - h / 2; b.add(wm); }
    skyline.add(b);
  }
  scene.add(skyline);

  // ---------- animation engine ----------
  const anims = [];
  const animate = (duration, update, ease = easeInOut) => new Promise((res) => anims.push({ start: performance.now(), duration, update, ease, res }));

  // ---------- tiles ----------
  const tiles = []; // { group, top, info, strip, houses: [] }
  const tileTops = [];
  let board = null;
  function build(b) {
    if (board) return;
    board = b;
    b.forEach((sp, i) => {
      const info = tileInfo(i);
      const group = new THREE.Group();
      group.position.set(info.x, TILE_H / 2, info.z);
      group.rotation.y = info.rot;
      const base = new THREE.Mesh(new THREE.BoxGeometry(info.w - 0.03, TILE_H, info.d - 0.03), new THREE.MeshStandardMaterial({ color: '#e9e1cc', roughness: 0.8 }));
      base.castShadow = true; base.receiveShadow = true;
      const topMat = new THREE.MeshStandardMaterial({ map: tileTexture(sp, info, renderer), roughness: 0.7 });
      const top = new THREE.Mesh(new THREE.PlaneGeometry(info.w - 0.04, info.d - 0.04).rotateX(-Math.PI / 2), topMat);
      top.position.y = TILE_H / 2 + 0.002;
      top.receiveShadow = true;
      top.userData.index = i;
      group.add(base, top);
      scene.add(group);
      tiles.push({ group, top, topMat, info, strip: null, houses: [], owner: null });
      tileTops.push(top);
    });
  }

  // Landing highlight that pulses over a tile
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
    animate(1400, (e, raw) => { glow.material.opacity = 0.55 * Math.sin(raw * Math.PI) * (0.7 + 0.3 * Math.sin(raw * Math.PI * 6)); }, (x) => x);
  }

  // ---------- buildings & ownership ----------
  const houseMat = new THREE.MeshStandardMaterial({ color: '#2fbf71', roughness: 0.5 });
  const hotelMat = new THREE.MeshStandardMaterial({ color: '#e63946', roughness: 0.5 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#7a4b2a', roughness: 0.6 });
  function makeHouse(hotel) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(hotel ? 0.5 : 0.17, hotel ? 0.2 : 0.14, 0.17), hotel ? hotelMat : houseMat);
    body.position.y = hotel ? 0.1 : 0.07;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(hotel ? 0.36 : 0.14, 0.11, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.z = hotel ? 0.45 : 1;
    roof.position.y = (hotel ? 0.2 : 0.14) + 0.05;
    g.add(body, roof);
    g.traverse((m) => { m.castShadow = true; });
    return g;
  }
  function setBuildings(i, n) {
    const t = tiles[i];
    const hotel = n === 5;
    const want = hotel ? 1 : n;
    const isHotelNow = t.houses.length === 1 && t.houses[0].userData.hotel;
    if (t.houses.length === want && isHotelNow === hotel) return;
    t.houses.forEach((h) => t.group.remove(h));
    t.houses = [];
    for (let k = 0; k < want; k++) {
      const h = makeHouse(hotel);
      h.userData.hotel = hotel;
      const x = hotel ? 0 : (k - (want - 1) / 2) * 0.22;
      h.position.set(x, TILE_H / 2 + 0.6, -t.info.d / 2 + 0.2);
      t.group.add(h);
      t.houses.push(h);
      const delay = k * 90;
      setTimeout(() => animate(500, (e) => { h.position.y = TILE_H / 2 + 0.6 * (1 - e); }, (x) => 1 - (1 - x) ** 3), delay);
    }
  }
  function setOwner(i, color, mortgaged) {
    const t = tiles[i];
    if (color && !t.strip) {
      t.strip = new THREE.Mesh(new THREE.BoxGeometry(t.info.w * 0.86, 0.05, 0.14), new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.25 }));
      t.strip.position.set(0, TILE_H / 2 + 0.03, t.info.d / 2 - 0.1);
      t.strip.castShadow = true;
      t.group.add(t.strip);
      t.strip.scale.set(0.01, 1, 1);
      animate(500, (e) => t.strip.scale.set(Math.max(0.01, e), 1, 1), easeOutBack);
      flash(i, color);
    } else if (!color && t.strip) {
      t.group.remove(t.strip); t.strip = null;
    }
    if (t.strip && color) { t.strip.material.color.set(color); t.strip.material.emissive.set(color); }
    t.topMat.color.set(mortgaged ? '#8a8a8a' : '#ffffff');
  }

  // ---------- pawns ----------
  const pawns = new Map(); // pid -> { group, pos, busy, ring }
  const pawnProfile = [[0, 0], [0.2, 0], [0.21, 0.03], [0.15, 0.07], [0.1, 0.12], [0.075, 0.28], [0.12, 0.33], [0.12, 0.36], [0.06, 0.38], [0, 0.38]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  function makePawn(color, label, isMe) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.35 });
    const body = new THREE.Mesh(new THREE.LatheGeometry(pawnProfile, 24), mat);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 16), mat);
    head.position.y = 0.46;
    body.castShadow = true; head.castShadow = true;
    g.add(body, head);
    const lbl = labelSprite(isMe ? `${label} (you)` : label, color, isMe);
    lbl.position.y = 0.9;
    g.add(lbl);
    let ring = null;
    if (isMe) {
      ring = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.34, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.y = 0.01;
      g.add(ring);
    }
    scene.add(g);
    return { group: g, ring, mat, label: lbl };
  }

  function slotPos(i, slot, count) {
    const t = tileInfo(i);
    if (count <= 1) return new THREE.Vector3(t.x, TILE_H, t.z);
    const ang = (slot / count) * Math.PI * 2 + Math.PI / 4;
    const r = t.corner ? 0.38 : 0.26;
    return new THREE.Vector3(t.x + Math.cos(ang) * r, TILE_H, t.z + Math.sin(ang) * r);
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
      if (from.distanceTo(target) > 0.01) animate(260, (e) => pw.group.position.lerpVectors(from, target, e));
    }
  }

  function syncPawns(players, meId, nameOf) {
    for (const p of players) {
      if (!pawns.has(p.id)) {
        const pw = makePawn(p.color, nameOf(p.id), p.id === meId);
        const t = tileInfo(p.pos);
        pw.group.position.set(t.x, TILE_H, t.z);
        pw.pos = p.pos;
        pawns.set(p.id, pw);
      }
    }
    for (const [id, pw] of pawns) if (!players.some((p) => p.id === id)) { scene.remove(pw.group); pawns.delete(id); }
  }

  // ---------- camera ----------
  let followMode = true;
  let goal = null; // { pos, target }
  let idleSpin = false;
  // Pull back just far enough that the whole board fits, whatever the screen shape.
  const overviewPose = () => {
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const portrait = camera.aspect < 0.9;
    const dist = Math.max(14, 6.0 / Math.tan(hHalf), 7.2 / Math.tan(vHalf));
    const elev = THREE.MathUtils.degToRad(portrait ? 66 : 50);
    return { pos: new THREE.Vector3(0, dist * Math.sin(elev), dist * Math.cos(elev)), target: new THREE.Vector3(0, 0, portrait ? 0.6 : 0.4) };
  };
  function tilePose(i) {
    const t = tileInfo(i);
    const out = new THREE.Vector3(t.x, 0, t.z).normalize();
    const portrait = camera.aspect < 0.9;
    const back = portrait ? 5.4 : 4.6;
    // Aim a little outside the pawn so it sits above the action panel at the bottom of the screen.
    const lead = portrait ? 0.35 : 0.6;
    return { pos: new THREE.Vector3(t.x + out.x * back, portrait ? 7.4 : 5.0, t.z + out.z * back), target: new THREE.Vector3(t.x + out.x * lead, 0, t.z + out.z * lead) };
  }
  controls.addEventListener('start', () => { goal = null; idleSpin = false; });
  function overview() { goal = overviewPose(); }
  function focusTile(i) { goal = tilePose(i); }

  // ---------- dice ----------
  const dieMats = FACE_VALUES.map((n) => new THREE.MeshStandardMaterial({ map: dieFace(n), roughness: 0.35 }));
  const dice = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), dieMats);
    m.castShadow = true;
    m.position.set(0, 0.25, 0);
    m.visible = false;
    scene.add(m);
    return m;
  });
  async function rollDice(values) {
    const restBase = new THREE.Vector3(-1.6, 0.25, 1.6);
    const spins = dice.map(() => new THREE.Vector3((3 + Math.random() * 3) * Math.PI * (Math.random() < 0.5 ? -1 : 1), (2 + Math.random() * 2) * Math.PI, (3 + Math.random() * 3) * Math.PI));
    const finals = values.map((v) => { const [x, z] = FACE_UP[v]; return new THREE.Euler(x, Math.random() * Math.PI * 2, z, 'YXZ'); });
    const ends = [restBase.clone(), restBase.clone().add(new THREE.Vector3(0.75, 0, 0.25))];
    const starts = ends.map((e) => e.clone().add(new THREE.Vector3(-2.5, 3.2, 2.5)));
    dice.forEach((d) => { d.visible = true; d.rotation.order = 'YXZ'; });
    await animate(1150, (e, raw) => {
      dice.forEach((d, k) => {
        const tt = Math.min(1, raw * 1.05 + k * 0.02);
        const bounce = Math.abs(Math.sin(tt * Math.PI * 2.5)) * (1 - tt) * 1.2;
        d.position.lerpVectors(starts[k], ends[k], 1 - (1 - tt) ** 2);
        d.position.y = 0.25 + Math.max(0, (starts[k].y - 0.25) * (1 - tt) ** 2.2) + bounce * 0.5;
        const left = (1 - tt) ** 2;
        d.rotation.set(finals[k].x + spins[k].x * left, finals[k].y + spins[k].y * left, finals[k].z + spins[k].z * left);
      });
    }, (x) => x);
  }

  // ---------- pawn movement ----------
  const hopTo = (pw, i) => {
    const from = pw.group.position.clone();
    const to = slotPos(i, 0, 1);
    return animate(230, (e) => {
      pw.group.position.lerpVectors(from, to, e);
      pw.group.position.y = TILE_H + Math.sin(e * Math.PI) * 0.45;
      const sq = 1 + Math.sin(e * Math.PI) * 0.12;
      pw.group.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    }, (x) => x).then(() => { pw.group.scale.set(1, 1, 1); pw.pos = i; });
  };
  async function walk(pid, from, steps, dir = 1) {
    const pw = pawns.get(pid);
    if (!pw) return;
    pw.busy = true;
    let pos = from;
    for (let k = 0; k < steps; k++) {
      pos = (pos + dir + 32) % 32;
      if (followMode) focusTile(pos);
      // eslint-disable-next-line no-await-in-loop
      await hopTo(pw, pos);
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
    if (followMode) focusTile(to);
    await animate(900, (e) => {
      pw.group.position.lerpVectors(from, end, e);
      pw.group.position.y = TILE_H + Math.sin(e * Math.PI) * 2.4;
      pw.group.rotation.y = e * Math.PI * 4;
    });
    pw.group.rotation.y = 0;
    pw.pos = to;
    pw.busy = false;
  }

  // ---------- floating text ----------
  const floats = [];
  function float(pid, text, color) {
    const pw = pawns.get(pid);
    if (!pw) return;
    const el = document.createElement('div');
    el.className = 'float-text';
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
      const t = (now - f.start) / 1800;
      if (t >= 1) { f.el.remove(); floats.splice(k, 1); continue; }
      proj.copy(f.base); proj.y += 1.1 + t * 0.9;
      proj.project(camera);
      f.el.style.transform = `translate(${(proj.x * 0.5 + 0.5) * w}px, ${(-proj.y * 0.5 + 0.5) * h}px) translate(-50%, -50%) scale(${1 + Math.sin(Math.min(1, t * 4) * Math.PI) * 0.25})`;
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
  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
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
    controls.autoRotate = idleSpin;
    controls.autoRotateSpeed = 0.6;
    for (const pw of pawns.values()) {
      if (pw.ring) { pw.ring.material.opacity = 0.45 + Math.sin(now / 300) * 0.35; pw.ring.scale.setScalar(1 + Math.sin(now / 300) * 0.08); }
      if (pw.active && !pw.busy) pw.group.position.y = TILE_H + Math.abs(Math.sin(now / 260)) * 0.08;
    }
    controls.update();
    updateFloats(now);
    renderer.render(scene, camera);
  });

  function reset() {
    for (const pw of pawns.values()) scene.remove(pw.group);
    pawns.clear();
    tiles.forEach((t, i) => { setOwner(i, null, false); t.houses.forEach((h) => t.group.remove(h)); t.houses = []; });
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
    setIdle(on) { idleSpin = on; if (on) goal = { pos: new THREE.Vector3(0, 10, 13), target: new THREE.Vector3(0, 0, 0) }; },
    setFollow(on) { followMode = on; if (!on) overview(); },
    get follow() { return followMode; },
    focusPlayer(pid) { const pw = pawns.get(pid); if (pw) focusTile(pw.pos); },
    sync(v, meId, nameOf) {
      syncPawns(v.players, meId, nameOf);
      v.board.forEach((sp, i) => {
        if (!['prop', 'transit', 'utility'].includes(sp.type)) return;
        const o = v.owner[i] && v.players.find((p) => p.id === v.owner[i]);
        setOwner(i, o ? o.color : null, !!v.mortgaged[i]);
        if (sp.type === 'prop') setBuildings(i, v.houses[i] || 0);
      });
      for (const [id, pw] of pawns) pw.active = !v.over && v.turn && v.turn.pid === id;
      layoutPawns(v.players);
    },
    showDice(values) {
      if (!values) return;
      dice.forEach((d, k) => {
        const [x, z] = FACE_UP[values[k]];
        d.rotation.order = 'YXZ';
        d.rotation.set(x, k * 0.6, z);
        d.position.set(-1.6 + k * 0.75, 0.25, 1.6 + k * 0.25);
        d.visible = true;
      });
    },
  };
}
