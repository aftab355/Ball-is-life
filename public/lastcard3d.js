/* Last Card in 3D: the table, deck, discard pile and flying cards, drawn with three.js behind the HTML.
   Lighting: one soft-shadowed key light, plus indirect light from a probe that photographs the scene itself
   and lights it with the result. Each capture includes the previous one, so light bounces more than once and
   the colour in play spills over everything. Contact shadows come from ambient occlusion (big screens only).
   The HTML decides where things go: 3D objects are placed under their HTML counterparts, so the layout,
   buttons and labels are the same with or without WebGL. Nothing is drawn while nothing moves. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const CW = 1; const CH = 1.456; const CT = 0.022; // a card
const GLOW = { r: '#e0203f', y: '#e8a200', g: '#0fae60', b: '#1f6cf0', '': '#6a55e8' };
const FACE = { r: ['#f0263f', '#b50d2e', '#fff'], y: ['#ffcb1f', '#f29a05', '#2b1c00'], g: ['#14a862', '#056f42', '#fff'], b: ['#2c7bf5', '#0d46bd', '#fff'], w: ['#23243a', '#0b0b14', '#fff'] };
const SUIT = { r: '♦', y: '★', g: '♣', b: '●' };
const FONT = '"LC Montserrat", system-ui, sans-serif';

export async function create() {
  await Promise.all([document.fonts.load(`800 80px ${FONT}`), document.fonts.load(`500 20px ${FONT}`)]).catch(() => {});
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const renderer = new THREE.WebGLRenderer({ antialias: small, alpha: false, powerPreference: 'high-performance' });
  const canvas = renderer.domElement;
  canvas.className = 'lc-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps card colours true
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#07080f');
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 80);
  camera.position.set(0, 14.5, 9.2);
  camera.lookAt(0, 0, 0.2);
  camera.updateMatrixWorld();

  // ---- the room: only the probe sees most of this, as the source of indirect light ----
  const glow = new THREE.Color(GLOW['']);
  const panel = (color, intensity, w, h, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); m.layers.set(1);
    scene.add(m);
    return m;
  };
  panel('#fff1dc', 9, 7, 3, [0, 17, -3]);
  panel('#cfe0ff', 3, 2, 9, [-16, 7, 2]);
  const glowPanels = [panel('#fff', 1, 14, 5, [0, 5, -16]), panel('#fff', 1, 3, 12, [16, 6, 0])];
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#0d0f1d', roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -2.6; floor.receiveShadow = true;
  scene.add(floor);

  // ---- lights ----
  const key = new THREE.SpotLight('#fff0db', 780, 0, 0.5, 0.9, 2);
  key.position.set(-6.5, 14.5, 3.2);
  key.target.position.set(0, 0, 0.6);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  key.shadow.camera.near = 6; key.shadow.camera.far = 30;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#9db8ff', 0.5);
  rim.position.set(8, 5, -9);
  scene.add(rim);
  // light bounced off the face of the top card on to the felt around it
  const bounce = new THREE.PointLight(glow, 3, 5, 2);
  scene.add(bounce);

  // ---- table ----
  function noise(size, fn) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); const d = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) { const v = fn(i % size, Math.floor(i / size)); d.data.set([v, v, v, 255], i * 4); }
    g.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  }
  const weave = noise(128, (x, y) => 120 + Math.random() * 90 + ((x + y) % 4 < 2 ? 25 : 0)); weave.repeat.set(14, 14);
  const felt = new THREE.MeshPhysicalMaterial({ color: '#444', roughness: 0.95, bumpMap: weave, bumpScale: 1.2, sheen: 0.35, sheenRoughness: 0.6 });
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.5, 96), felt);
  top.position.y = -0.25; top.receiveShadow = true;
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 20, 128), new THREE.MeshPhysicalMaterial({ color: '#2b160d', roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.12 }));
  rail.rotation.x = Math.PI / 2; rail.scale.z = 5; rail.castShadow = rail.receiveShadow = true;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.945, 0.006, 8, 128), new THREE.MeshStandardMaterial({ color: '#e9c46a', metalness: 1, roughness: 0.25 }));
  trim.rotation.x = Math.PI / 2; trim.position.y = 0.01;
  table.add(top, rail, trim);
  scene.add(table);

  // ---- cards ----
  function rounded(w, h, r) {
    const s = new THREE.Shape(); const x = -w / 2; const y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }
  // Lies flat, face up, with its bottom at y = 0. Material groups: face, back, edge.
  function cardGeometry(thick) {
    const shape = rounded(CW, CH, 0.12);
    const flat = (z, flip) => {
      const g = new THREE.ShapeGeometry(shape, 6);
      const p = g.attributes.position; const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / CW + 0.5, p.getY(i) / CH + 0.5);
      if (flip) g.rotateY(Math.PI);
      g.translate(0, 0, z);
      return g.toNonIndexed();
    };
    const side = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 6 });
    // keep only the walls (group 1) of the extrusion
    const wall = side.groups[1]; const s = side.index ? side.toNonIndexed() : side;
    const walls = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv']) { const a = s.attributes[n]; walls.setAttribute(n, new THREE.BufferAttribute(a.array.slice(wall.start * a.itemSize, (wall.start + wall.count) * a.itemSize), a.itemSize)); }
    const g = mergeGeometries([flat(thick), flat(0, true), walls], true);
    g.rotateX(-Math.PI / 2);
    return g;
  }
  const cardGeo = cardGeometry(CT);

  const textures = new Map();
  function paint(draw) {
    const c = document.createElement('canvas'); c.width = 352; c.height = 512;
    draw(c.getContext('2d'), 352, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }
  function no(g, x, y, r) { g.lineWidth = r * 0.36; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.moveTo(x - r * 0.68, y + r * 0.68); g.lineTo(x + r * 0.68, y - r * 0.68); g.stroke(); }
  function faceTexture(c, label, name) {
    const id = `${c.c}${c.k}`;
    if (textures.has(id)) return textures.get(id);
    const [a, b, ink] = FACE[c.c || 'w'];
    const t = paint((g, w, h) => {
      const inset = c.c ? 18 : 28;
      if (c.c) { g.fillStyle = '#fbfbff'; g.fillRect(0, 0, w, h); } else {
        const cg = g.createConicGradient(Math.PI / 4, w / 2, h / 2);
        [['#2c7bf5', 0], ['#14a862', 0.25], ['#ffcb1f', 0.5], ['#f0263f', 0.75]].forEach(([col, at]) => { cg.addColorStop(at, col); cg.addColorStop(at + 0.249, col); });
        g.fillStyle = cg; g.fillRect(0, 0, w, h);
      }
      const lg = g.createLinearGradient(0, 0, w, h); lg.addColorStop(0, a); lg.addColorStop(1, b);
      g.fillStyle = lg; g.beginPath(); g.roundRect(inset, inset, w - inset * 2, h - inset * 2, 30); g.fill();
      g.save(); g.clip(); g.fillStyle = 'rgba(255,255,255,.14)';
      g.beginPath(); g.moveTo(w * 0.52, 0); g.lineTo(w * 0.78, 0); g.lineTo(w * 0.42, h); g.lineTo(w * 0.16, h); g.fill(); g.restore();
      g.fillStyle = g.strokeStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
      const big = c.k === 'skip' || c.k === 'skipall' ? null : label;
      if (c.k === 'skip') no(g, w / 2, h / 2 - 10, 62);
      else if (c.k === 'skipall') { no(g, w / 2 - 62, h / 2 - 10, 46); no(g, w / 2 + 62, h / 2 - 10, 46); } else {
        g.font = `800 ${big.length > 2 ? 108 : 190}px ${FONT}`;
        g.fillText(big, w / 2, h / 2 - 6);
      }
      if (name) { g.font = `800 27px ${FONT}`; name.split(' ').reduce((ls, x) => { const l = ls[ls.length - 1]; if (`${l} ${x}`.length < 14) ls[ls.length - 1] = `${l} ${x}`.trim(); else ls.push(x); return ls; }, ['']).forEach((l, i) => g.fillText(l, w / 2, h * 0.71 + i * 30)); }
      for (const turn of [0, 1]) {
        g.save(); if (turn) { g.translate(w, h); g.rotate(Math.PI); }
        if (big) { g.font = `800 ${big.length > 2 ? 34 : 48}px ${FONT}`; g.fillText(big, inset + 40, inset + 38); } else no(g, inset + 38, inset + 38, 17);
        if (c.c) { g.font = `36px ${FONT}`; g.fillText(SUIT[c.c], inset + 40, inset + 80); }
        g.restore();
      }
    });
    textures.set(id, t);
    return t;
  }
  const backTexture = paint((g, w, h) => {
    g.fillStyle = '#fbfbff'; g.fillRect(0, 0, w, h);
    g.beginPath(); g.roundRect(18, 18, w - 36, h - 36, 30); g.save(); g.clip();
    g.fillStyle = '#1b1740'; g.fillRect(0, 0, w, h); g.strokeStyle = '#342b7c'; g.lineWidth = 16;
    for (let i = -h; i < w; i += 44) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke(); }
    g.restore(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 120px ${FONT}`; g.fillText('LC', w / 2, h / 2);
  });
  const coat = (map) => new THREE.MeshPhysicalMaterial({ map, roughness: 0.62, specularIntensity: 0.45, clearcoat: 0.12, clearcoatRoughness: 0.3 });
  const backMat = coat(backTexture);
  const edgeMat = new THREE.MeshStandardMaterial({ color: '#e9e9f2', roughness: 0.7 });
  const lines = noise(64, (x, y) => (y % 4 < 1 ? 150 : 250)); lines.repeat.set(1, 6);
  const stackMat = new THREE.MeshStandardMaterial({ color: '#e9e9f2', roughness: 0.75, map: lines });
  const faceMats = new Map();
  function makeCard(info) {
    let face = backMat;
    if (info) { const id = `${info.card.c}${info.card.k}`; if (!faceMats.has(id)) faceMats.set(id, coat(faceTexture(info.card, info.label, info.name))); face = faceMats.get(id); }
    const m = new THREE.Mesh(cardGeo, [face, backMat, edgeMat]);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  const deck = new THREE.Mesh(cardGeometry(1), [backMat, backMat, stackMat]);
  deck.castShadow = deck.receiveShadow = true;
  scene.add(deck);
  const pile = new THREE.Group(); const fans = new THREE.Group(); const flying = new THREE.Group();
  scene.add(pile, fans, flying);

  // ---- where things go: HTML position -> point on the table ----
  let box = { left: 0, top: 0, width: 1, height: 1 };
  const ray = new THREE.Raycaster(); const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function ground(x, y) { // x, y in stage pixels
    ray.setFromCamera(new THREE.Vector2((x / box.width) * 2 - 1, 1 - (y / box.height) * 2), camera);
    return ray.ray.intersectPlane(plane, new THREE.Vector3()) || new THREE.Vector3();
  }
  function place(rect) { // centre and card size in world units; the rect is a viewport rect
    const x = rect.left - box.left + rect.width / 2; const y = rect.top - box.top + rect.height / 2;
    const p = ground(x, y);
    return { p, s: ground(x - rect.width / 2, y).distanceTo(ground(x + rect.width / 2, y)) / CW };
  }

  // ---- image: ambient occlusion on big screens, plain on small ones ----
  let composer = null; let gtao = null;
  if (!small) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    gtao = new GTAOPass(scene, camera, 4, 4);
    gtao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1, scale: 1.15, samples: 16 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    composer.addPass(gtao);
    composer.addPass(new OutputPass());
  }

  // ---- indirect light ----
  const probeTarget = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(0.3, 60, probeTarget);
  probe.position.set(0, 2.4, 0.4); probe.layers.enable(1);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let env = null;
  function bounceLight(times = 1) {
    for (let i = 0; i < times; i++) {
      flying.visible = false;
      probe.update(renderer, scene);
      flying.visible = true;
      const next = pmrem.fromCubemap(probeTarget.texture);
      scene.environment = next.texture;
      if (env) env.dispose();
      env = next;
    }
  }
  scene.environmentIntensity = 0.85;
  const tint = new THREE.Color();
  function setGlow() {
    felt.color.copy(glow).multiplyScalar(0.3); felt.sheenColor.copy(glow);
    glowPanels.forEach((p) => p.material.color.copy(glow).multiplyScalar(4));
    bounce.color.copy(glow);
    scene.background.copy(glow).multiplyScalar(0.035);
  }

  // ---- animation loop: runs only while something moves ----
  let layoutKey = '';
  let running = false; let lost = false;
  const tweens = new Set();
  const draw = () => { if (composer) composer.render(); else renderer.render(scene, camera); };
  // If this device can't keep up, drop the costly parts once and carry on.
  let slow = 0; let lastFrame = 0;
  function pace(now) {
    const gap = now - lastFrame; lastFrame = now;
    if (gap > 500) return; // the loop had been asleep
    slow = gap > 45 ? slow + 1 : Math.max(0, slow - 1);
    if (slow < 12) return;
    slow = -1e9;
    if (composer) { composer.dispose(); composer = null; }
    key.shadow.mapSize.set(1024, 1024); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
    renderer.setPixelRatio(1); layoutKey = '';
    const s = canvas.getBoundingClientRect(); renderer.setSize(Math.round(s.width), Math.round(s.height), false);
  }
  function frame(now) {
    pace(now);
    for (const t of tweens) {
      const k = Math.min(1, Math.max(0, (now - t.at) / t.dur));
      t.step(k);
      if (k === 1) { tweens.delete(t); if (t.done) t.done(); }
    }
    draw();
    if (tweens.size && canvas.isConnected && !lost) requestAnimationFrame(frame);
    else { running = false; if (!canvas.isConnected) { tweens.forEach((t) => { t.step(1); if (t.done) t.done(); }); tweens.clear(); } }
  }
  function wake() { if (!running && !lost) { lastFrame = 0; running = true; requestAnimationFrame(frame); } }
  function tween(dur, delay, step, done) { tweens.add({ at: performance.now() + delay, dur, step, done }); wake(); }
  const ease = (k) => 1 - (1 - k) ** 3;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; api.failed = true; document.body.classList.remove('lc-3d'); });

  let color = null; let pileSpot = null; let deckSpot = null; let hideTop = 0;
  const api = {
    canvas,
    failed: false,
    /** Put the canvas into the freshly rendered stage and match the scene to it. */
    sync(stage, v, describe, compact) {
      stage.prepend(canvas);
      box = stage.getBoundingClientRect();
      const w = Math.round(stage.clientWidth); const h = Math.round(stage.clientHeight);
      const deckEl = stage.querySelector('#lc-deck'); const pileEl = stage.querySelector('#lc-discard');
      const size = `${w}x${h}`;
      if (size !== layoutKey) {
        layoutKey = size;
        renderer.setSize(w, h, false); if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
        camera.aspect = w / h;
        // Keep the table the same size on screen, whatever the shape of the stage.
        camera.fov = Math.min(60, 32 * Math.max(1, (h / 730)));
        camera.updateProjectionMatrix();
      }
      const narrow = w < 700;
      const c = deckEl.getBoundingClientRect(); const cy = c.top - box.top + c.height / 2;
      const rx = Math.max(ground(w * (narrow ? 1.02 : compact ? 0.8 : 0.9), cy).x, 2);
      // The table fills the space the layout gives it, between the seats and the hand.
      const zone = stage.querySelector(compact ? '.lc-center' : '.lc-table').getBoundingClientRect();
      const y0 = zone.top - box.top; const y1 = zone.bottom - box.top;
      const near = ground(w / 2, y1 + (compact ? 6 : -4)).z; const far = ground(w / 2, compact ? y0 - 4 : y0 + (y1 - y0) * 0.17).z;
      table.position.set(0, 0, (near + far) / 2);
      table.scale.set(rx, 1, (near - far) / 2);
      deckSpot = place(c); pileSpot = place(pileEl.getBoundingClientRect());

      const tall = Math.max(0.04, Math.min(1.1, v.pile * 0.0065));
      deck.position.copy(deckSpot.p); deck.scale.set(deckSpot.s, tall * deckSpot.s, deckSpot.s); deck.visible = v.pile > 0;

      pile.clear();
      [...v.under, v.top].forEach((x, i, all) => {
        const m = makeCard(describe(x));
        m.position.copy(pileSpot.p); m.position.y = i * CT * 1.3 * pileSpot.s; m.scale.setScalar(pileSpot.s);
        m.rotation.y = -THREE.MathUtils.degToRad(((x.id * 47) % 23) - 11);
        if (i === all.length - 1) { m.visible = performance.now() >= hideTop; pile.userData.top = m; }
        pile.add(m);
      });
      bounce.position.copy(pileSpot.p); bounce.position.y = 1.1;

      fans.clear();
      stage.querySelectorAll('.lc-mini').forEach((el) => {
        const r = el.getBoundingClientRect(); if (!r.width) return;
        const n = el.children.length; const { p, s } = place({ left: r.left + r.width / 2 - 21, top: r.top, width: 42, height: r.height });
        const g = new THREE.Group(); g.position.copy(p); g.position.y = 0.6 * s;
        g.rotation.set(-0.8, Math.atan2(p.x, 9) * -0.35, 0, 'YXZ'); g.scale.setScalar(s);
        for (let i = 0; i < n; i++) {
          const k = i - (n - 1) / 2; const m = makeCard(null);
          const a = -k * 0.13; m.rotation.order = 'ZXY'; m.rotation.set(Math.PI / 2, 0, a);
          m.position.set(Math.sin(-a) * 1.9, Math.cos(a) * 1.9 - 1.9, k * 0.03); g.add(m);
        }
        fans.add(g);
      });

      const want = v.color || '';
      if (want !== color) {
        const from = glow.clone(); tint.set(GLOW[want]); const to = tint.clone();
        if (color === null) { glow.copy(to); setGlow(); bounceLight(3); } else {
          let last = 0;
          tween(700, 0, (k) => { glow.copy(from).lerp(to, ease(k)); setGlow(); if (k - last > 0.2 || k === 1) { last = k; bounceLight(k === 1 ? 2 : 1); } });
        }
        color = want;
      }
      if (!running) draw(); // same frame as the new HTML, so nothing flickers
    },
    /** Fly a card between two viewport rects. info: the card's face, or null to show its back. */
    fly(from, to, { info = null, delay = 0, dur = 480, toPile = false } = {}) {
      const a = place(from); const b = toPile ? pileSpot : place(to);
      const m = makeCard(info);
      const size = pileSpot.s; const s0 = Math.min(size, a.s * 1.2); const s1 = toPile ? size : size * 0.55;
      const spin = info ? Math.PI * 2 : Math.PI * (1 + Math.random());
      const lift = 1.6 + Math.random() * 0.8;
      const endRot = toPile && pile.userData.top ? pile.userData.top.rotation.y : spin;
      const topMesh = toPile ? pile.userData.top : null;
      m.visible = false; flying.add(m);
      if (topMesh) { topMesh.visible = false; hideTop = performance.now() + delay + dur; }
      tween(dur, delay, (k) => {
        const e = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2;
        m.visible = k > 0;
        m.position.lerpVectors(a.p, b.p, e); m.position.y = Math.sin(Math.PI * k) * lift + (toPile ? 5 * CT * size : 0.15) + (1 - e) * 0.5;
        m.rotation.set(Math.sin(Math.PI * k) * (info ? 0.9 : 0.5), endRot + (1 - e) * spin, Math.sin(Math.PI * k) * 0.45);
        m.scale.setScalar(s0 + (s1 - s0) * e);
      }, () => { flying.remove(m); if (toPile && pile.userData.top && performance.now() >= hideTop - 30) { hideTop = 0; pile.userData.top.visible = true; } });
    },
    clear() { tweens.forEach((t) => { t.step(1); if (t.done) t.done(); }); tweens.clear(); flying.clear(); hideTop = 0; },
  };
  return api;
}
