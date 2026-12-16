import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FOV = 40, ROD_Y = 1.95, SP = 0.36, GAP = 1.2, WALL_Z = -1;
const JS = 0.8, NECK = 0.2, BODY_X = -0.035;  // modelo com 1 de altura -> 80 cm; gola 20 cm abaixo do gancho; corpo do cabide desviado 3,5 cm
const RY = 0.87, RY_HOV = 0.35, THIN = 0.45;  // ~50 graus no varao (frentes em fila); sob o rato abre para ~20; z x0.45 = tecido fino
const HAND_D = 1.9;                            // distancia da "mao" a camara
// fundo renderizado no Blender (blender/locker.py): 1 tile = 14.3 m de largura, 4.977 m de altura
const BACK_T = 14.3, BACK_H = 4.977, BACK_ROD = 0.6115, PARALLAX = 0.65;
const asset = (p) => new URL(p, import.meta.url).href;
const ORDER = ['Camisolas', 'Antigas', 'Crianca', 'Adulto', 'NBA'];
const NAMES = { Crianca: 'Criança' };
const ANCH = { atuais: ['Camisolas'], antigas: ['Antigas'], kits: ['Crianca', 'Adulto'], nba: ['NBA'] };
const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const TAU = Math.PI * 2;

const canvasTex = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), c);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

function labelTex(title, count) {
  return canvasTex(1200, 252, (x) => {
    x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 18;
    x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    x.font = '800 118px "Playfair Display",Georgia,serif';
    x.fillText(title, 10, 150);
    x.shadowBlur = 8; x.fillStyle = '#b9ad9f';
    x.fillRect(12, 196, 44, 2);
    x.font = '600 28px Inter,system-ui,sans-serif';
    if ('letterSpacing' in x) x.letterSpacing = '7px';
    x.fillText(`${count} ${count === 1 ? 'PEÇA' : 'PEÇAS'}`, 72, 206);
  });
}

// malha piquê: mapa de alturas em tijolo -> normal map (tiling)
function knitTex() {
  const N = 64, P = 8;
  const H = (x, y) => {
    const row = Math.floor(y / P);
    const u = (((x + (row & 1) * P / 2) % P) + P) % P / P, v = ((y % P) + P) % P / P;
    return Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
  };
  const t = canvasTex(N, N, (x) => {
    const im = x.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) {
      const dx = (H(i + 1, y) - H(i - 1, y)) * 1.6, dy = (H(i, y + 1) - H(i, y - 1)) * 1.6;
      const l = Math.hypot(dx, dy, 1), o = (y * N + i) * 4;
      im.data[o] = (-dx / l * 0.5 + 0.5) * 255; im.data[o + 1] = (dy / l * 0.5 + 0.5) * 255; im.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[o + 3] = 255;
    }
    x.putImageData(im, 0, 0);
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 19);
  return t;
}

// tecido no vertex shader (espaco do modelo: gola em 0, bainha em y=-1).
// dobras verticais a partir dos ombros + ondulacao da bainha (peso = distancia ao topo) + atraso por inercia (uLag/uSpin)
const timeU = { value: 0 };
const CLOTH_HEAD = `uniform float uT; uniform vec3 uLag; uniform float uSpin; uniform float uPh; varying float vSide;
float foldH(vec2 p) {
  float w = smoothstep(0.06, 1.0, -p.y);
  float f = sin(p.x * 23.0 + sin(p.y * 4.0 + uPh) * 1.6 + uPh) * 0.6 + sin(p.x * 41.0 - p.y * 6.0 + uPh * 2.0) * 0.25;
  float hem = smoothstep(0.72, 1.0, -p.y) * sin(p.x * 16.0 + uT * 1.3 + uPh);
  return w * w * 0.03 * f + 0.02 * hem + 0.004 * w * sin(p.x * 9.0 + uT * 0.8 + uPh);
}
`;
function clothCompile(sh) {
  Object.assign(sh.uniforms, this.userData.u, { uT: timeU });
  // faces laterais (|n.z| pequeno) ficam com a cor media da camisola em vez da foto esticada
  sh.fragmentShader = 'varying float vSide; uniform vec3 uSide;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    diffuseColor.rgb = mix(diffuseColor.rgb, uSide, 1.0 - smoothstep(0.3, 0.6, abs(vSide)));`);
  sh.vertexShader = CLOTH_HEAD + sh.vertexShader
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
    vSide = normal.z;
    #ifndef NO_FOLD
    { float e = 0.004; vec2 q = position.xy;
      float fx = (foldH(q + vec2(e, 0.)) - foldH(q - vec2(e, 0.))) / (2. * e);
      float fy = (foldH(q + vec2(0., e)) - foldH(q - vec2(0., e))) / (2. * e);
      objectNormal = normalize(objectNormal + vec3(-fx, -fy, 0.) * sign(objectNormal.z) * step(0.3, abs(objectNormal.z))); }
    #endif`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifndef NO_FOLD
    transformed.z += foldH(position.xy);
    #endif
    { float wv = clamp(-position.y, 0., 1.);
      float wl = wv * wv + 0.35 * smoothstep(0.22, 0.4, abs(position.x)) * step(-0.45, position.y);
      transformed.x += (uLag.x - uSpin * position.z) * wl;
      transformed.z += (uLag.z + uSpin * position.x) * wl; }`);
}

// cor media (pesada pelo alfa) da foto, escurecida: cor das faces laterais
function sideColor(img, k = 0.72) {
  const c = new THREE.Color(0x222222);
  try {
    const cv = document.createElement('canvas'); cv.width = cv.height = 8;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gr = 0, b = 0, w = 0;
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; r += d[i] * a; gr += d[i + 1] * a; b += d[i + 2] * a; w += a; }
    if (w) c.setRGB((r / w / 255) * k, (gr / w / 255) * k, (b / w / 255) * k, THREE.SRGBColorSpace);
  } catch {} // CORS sem permissao -> cinzento escuro
  return c;
}

export function initScene(container, products) {
  const labels = [];
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  let rm = mq.matches;
  mq.addEventListener?.('change', (e) => { rm = e.matches; });

  // ---- layout por categoria ----
  const cats = [...new Set(products.map((p) => p.categoria))].sort((a, b) => {
    const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const sections = [];
  let cursor = 0;
  for (const cat of cats) {
    const items = products.filter((p) => p.categoria === cat);
    const len = (items.length - 1) * SP;
    sections.push({ cat, items, start: cursor, len });
    cursor += len + GAP;
  }
  const minX = 0, maxX = Math.max(0, cursor - GAP), midX = (minX + maxX) / 2;

  // ---- renderer / cena ----
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050403);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  scene.environmentIntensity = 0.6;
  new RGBELoader().load(asset('./env/locker_env.hdr'), (hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture;
    hdr.dispose(); pm.dispose();
  }, undefined, () => {});
  scene.add(new THREE.HemisphereLight(0xfff1e0, 0x2a2018, 1.4));
  const key = new THREE.DirectionalLight(0xfff0dc, 2.4);
  // luz de estudio do modo inspecao (intensidade sobe com `ins`)
  const stKey = new THREE.DirectionalLight(0xffffff, 0), stRim = new THREE.DirectionalLight(0xdfe8ff, 0);
  scene.add(key, key.target, stKey, stKey.target, stRim, stRim.target);

  const backTex = new THREE.TextureLoader().load(asset('./env/locker_back.webp'), undefined, undefined, () => {});
  backTex.colorSpace = THREE.SRGBColorSpace;
  backTex.wrapS = THREE.MirroredRepeatWrapping;
  backTex.repeat.set(2, 1);
  backTex.anisotropy = aniso;
  const backMat = new THREE.MeshBasicMaterial({ map: backTex, toneMapped: false });
  backMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float bl = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
      vec3 bc = mix(vec3(bl), diffuseColor.rgb, .55);
      diffuseColor.rgb = bc * (.1 + 1.15 * bl) * vec3(.62, .52, .44);`);
  };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(BACK_T * 2, BACK_H), backMat);
  back.position.set(minX, 0, WALL_Z);
  scene.add(back);

  // varao + suportes + rotulo por secao
  const rodMat = new THREE.MeshStandardMaterial({ color: 0xb0a89c, metalness: 0.75, roughness: 0.28 });
  for (const s of sections) {
    const len = s.len + 0.7, cx = s.start + s.len / 2;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, len, 14).rotateZ(Math.PI / 2), rodMat);
    rod.position.set(cx, ROD_Y, 0);
    scene.add(rod);
    for (const bx of [cx - len / 2, cx + len / 2]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), rodMat);
      cap.position.set(bx, ROD_Y, 0);
      scene.add(cap);
    }
    const title = (NAMES[s.cat] || s.cat).replace(/^(.)(.*)$/, (_, a, b) => a.toUpperCase() + b.toLowerCase());
    const lab = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.21).translate(0.5, 0, 0),
      new THREE.MeshBasicMaterial({ map: labelTex(title, s.items.length), transparent: true, toneMapped: false, depthWrite: false }),
    );
    lab.position.set(s.start - 0.22, ROD_Y + 0.15, 0.05);
    labels.push(lab);
    scene.add(lab);
  }

  // escurecimento atras da camisola em inspecao
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x030303, transparent: true, opacity: 0, depthWrite: false }));
  veil.renderOrder = 5;
  scene.add(veil);

  const knit = knitTex();
  const hangerMat = new THREE.MeshPhysicalMaterial({ color: 0xc9c4bc, metalness: 0.9, roughness: 0.3 });
  const blobTex = canvasTex(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  }, false);
  const blobGeo = new THREE.PlaneGeometry(0.6, 0.85);
  const slotGeo = new THREE.BoxGeometry(0.3, 1, 0.3).translate(0, -0.5, 0);

  // ---- camisolas ----
  const jerseys = [];
  sections.forEach((s, si) => s.items.forEach((p, ii) => {
    const x0 = s.start + ii * SP, ry = RY + Math.sin(x0 * 12.9) * 0.05;
    const g = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group();
    g.rotation.order = 'YXZ';
    body.position.set(BODY_X, -NECK, 0);
    body.scale.set(JS, JS, JS * THIN);
    pivot.add(body); g.add(pivot);
    g.visible = false;
    const blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0, depthWrite: false }));
    blob.position.set(x0 + 0.06, ROD_Y - 0.62, WALL_Z + 0.05);
    const slot = new THREE.Mesh(slotGeo); // so para o raycast do lugar vazio (nao entra na cena)
    slot.position.set(x0, ROD_Y, 0); slot.updateMatrixWorld();
    scene.add(g, blob);
    const j = {
      p, si, ii, x0, ry, g, pivot, body, blob, slot, hit: [], mats: [], state: '', mode: 'rod', fly: null, flat: false,
      s: { x: x0, y: ROD_Y + 0.025, z: 0, ry, rx: 0, rz: 0, sc: 1 }, v: { x: 0, y: 0, z: 0, ry: 0, rx: 0, rz: 0, sc: 0 },
      pvx: 0, pvz: 0, az: 0, azv: 0, ax: 0, axv: 0, sp: 0, spv: 0,
      u: { uLag: { value: new THREE.Vector3() }, uSpin: { value: 0 }, uPh: { value: (x0 * 7.31) % TAU }, uSide: { value: new THREE.Color(0x222222) } },
    };
    slot.userData.slot = j;
    jerseys.push(j);
  }));
  const byId = (id) => jerseys.find((j) => j.p.id === id);

  // teclado: um botao por camisola (Tab percorre, Enter tira/devolve); o canvas e aria-hidden
  let kb = null;
  const rack = document.getElementById('rack');
  if (rack) for (const j of jerseys) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rack-item'; b.setAttribute('aria-pressed', 'false');
    b.textContent = `${j.p.nome} · ${j.p.preco.toFixed(2).replace('.', ',')}€`;
    b.onfocus = () => { kb = j; if (j.mode === 'rod') goal = Math.min(maxX, Math.max(minX, j.x0)); };
    b.onblur = () => { if (kb === j) kb = null; };
    b.onclick = () => { if (insp) return; if (j.mode === 'hand') release(j); else if (j.mode === 'rod') grab(j); };
    j.btn = b;
    rack.append(b);
  }

  // ---- carregamento preguicoso: cabide, GLB e texturas so perto da camara ----
  const gltf = new GLTFLoader();
  let hangerSrc = null;
  gltf.loadAsync(asset('./models/hanger.glb')).then((gl) => {
    hangerSrc = gl.scene;
    hangerSrc.traverse((o) => { if (o.isMesh) o.material = hangerMat; });
    jerseys.forEach((j) => { if (j.state === 'ok') j.pivot.add(hangerSrc.clone()); });
  }).catch(() => {});
  const models = fetch(asset('./models/jerseys/index.json')).then((r) => r.json()).catch(() => ({}));
  const texLoader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  const tex = (url) => new Promise((res, rej) => texLoader.load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; res(t); }, undefined, rej));
  const cloth = (j, map, fallback) => {
    const m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.75, sheen: 0.6, sheenRoughness: 0.8, sheenColor: 0xffffff, normalMap: knit, normalScale: new THREE.Vector2(0.3, 0.3) });
    if (fallback) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
    m.userData.u = j.u;
    m.onBeforeCompile = clothCompile; // mesma funcao -> mesmo programa para todas as camisolas
    j.mats.push(m);
    return m;
  };

  let inflight = 0;
  async function load(j) {
    j.state = 'loading'; inflight++;
    try {
      const id = j.p.id, has = (await models)[id];
      const [front, backT, gl] = await Promise.all([
        tex(j.p.imagem),
        has ? tex(j.p.imagem.replace(/(\.\w+)$/, '_back$1')).catch(() => null) : null,
        has ? gltf.loadAsync(asset(`./models/jerseys/${id}.glb`)).catch(() => null) : null,
      ]);
      if (gl) for (const t of [front, backT]) if (t) { t.flipY = false; t.needsUpdate = true; } // UV glTF: v=0 em cima
      j.u.uSide.value.copy(sideColor(front.image));
      if (backT) { backT.repeat.x = -1; backT.offset.x = 1; } // UV planar da frente -> costas espelhadas em u
      if (gl) {
        gl.scene.traverse((o) => {
          if (!o.isMesh) return;
          o.material = cloth(j, o.material.name === 'back' ? (backT || front) : front);
          o.userData.j = j; j.hit.push(o);
        });
        j.body.add(gl.scene);
      } else {
        // shortcut: camisola sem GLB = plano curvo com a foto (as costas mostram a frente); correr tools/jerseys/build.mjs para ter o modelo
        const a = front.image.width / front.image.height;
        const geo = new THREE.PlaneGeometry(a, 1, 16, 20).translate(0, -0.5, 0);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, 0.06 * (1 - 4 * (pos.getX(i) / a) ** 2));
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, cloth(j, front, true));
        m.userData.j = j; j.hit.push(m);
        j.body.add(m);
      }
      if (hangerSrc) j.pivot.add(hangerSrc.clone());
      j.g.visible = true; j.state = 'ok';
      if (j.mode === 'rod' && !rm) { j.s.y += 0.08; j.azv += 0.9; } // pendura-se com um pequeno balanco
    } catch { j.state = 'err'; }
    inflight--;
  }
  function pump() {
    const range = halfW + 2;
    const near = jerseys.filter((j) => !j.state && Math.abs(j.x0 - camX) < range).sort((a, b) => Math.abs(a.x0 - camX) - Math.abs(b.x0 - camX));
    for (const j of near) { if (inflight >= 4) break; load(j); }
  }

  // ---- camara ----
  let camX = minX, camY = 1.5, goal = null, camZ = 2.6, halfW = 1.5, aspect = 1, mobile = false;
  let vel = 0, drag = null, mouse = null, hov = null, hovKey = null;
  const clampX = () => {
    const lo = Math.min(minX, midX), hi = Math.max(maxX, midX);
    if (camX < lo || camX > hi) { camX = Math.min(hi, Math.max(lo, camX)); vel = 0; }
  };
  function resize() {
    const w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight;
    renderer.setSize(w, h);
    aspect = w / h;
    mobile = w <= 700;
    camZ = aspect >= 1 ? 2.35 : 2.35 + (1 - aspect) * 1.6;
    halfW = tanHalf * camZ * aspect;
    camY = ROD_Y - 0.45;
    // o varao do render (0.61 m acima do centro do plano, na parede) projeta-se em cima do varao 3D a qualquer distancia
    back.position.y = camY + ((ROD_Y - camY) * (camZ - WALL_Z)) / camZ - BACK_ROD;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();
  const anchorX = () => {
    const cs = ANCH[location.hash.slice(1).toLowerCase()], s = cs && sections.find((q) => cs.includes(q.cat));
    return s ? Math.min(s.start - 0.3 + halfW * 0.85, s.start + s.len / 2) : null;
  };
  camX = anchorX() ?? Math.min(maxX, halfW * 0.85 - 0.3);
  clampX();
  window.addEventListener('hashchange', () => { goal = anchorX(); });

  // ---- mao + inspecao ----
  const hand = [];
  let insp = null, ins = 0, yaw = 0, yawV = 0, pitch = 0;
  const emit = () => (jerseys.forEach((j) => j.btn?.setAttribute('aria-pressed', String(j.mode === 'hand'))), window.dispatchEvent(new CustomEvent('jersey:hand', { detail: { ids: hand.map((j) => j.p.id) } })));
  function grab(j) {
    j.mode = 'hand'; hand.push(j);
    if (!rm) { j.azv += 2; j.axv -= 1; }
    emit();
  }
  function release(j) {
    const i = hand.indexOf(j);
    if (i < 0) return;
    hand.splice(i, 1);
    j.mode = 'rod';
    if (insp === j) window.dispatchEvent(new CustomEvent('jersey:inspect', { detail: { id: null } }));
    emit();
  }
  function setInsp(j) {
    for (const l of labels) l.visible = !j; // rótulos do varão não competem com o título da inspeção
    if (insp && insp !== j) insp.s.ry = Math.atan2(Math.sin(insp.s.ry), Math.cos(insp.s.ry)); // volta pelo caminho curto
    insp = j;
    drag = null; vel = 0; goal = null;
    if (j) { yaw = j.s.ry; yawV = 0; pitch = 0; }
    // pagina e varao bloqueados enquanto se inspeciona
    document.documentElement.classList.toggle('inspecting', !!j);
    window.lenis?.[j ? 'stop' : 'start']?.();
  }
  function toRod(j) {
    j.mode = 'rod'; j.fly = null;
    Object.assign(j.s, { x: j.x0, y: ROD_Y + 0.12, z: 0, sc: 0.3, rz: 0, rx: 0 });
    for (const k in j.v) j.v[k] = 0;
  }
  window.addEventListener('jersey:release', (e) => { const j = byId(e.detail?.id); if (j) release(j); });
  window.addEventListener('jersey:inspect', (e) => { const j = byId(e.detail?.id); setInsp(j && j.state === 'ok' ? j : null); });
  window.addEventListener('hand:clear', (e) => {
    const list = hand.splice(0);
    if (insp) setInsp(null);
    emit();
    list.forEach((j, i) => {
      if (rm || !e.detail) return toRod(j);
      j.mode = 'fly';
      j.fly = { t: -i * 0.06, fx: j.s.x, fy: j.s.y, fz: j.s.z, sc: j.s.sc, x: e.detail.x, y: e.detail.y };
    });
  });

  // ---- input ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tmp = new THREE.Vector3();
  const setNdc = (cx, cy) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  };
  function pick(cx, cy) {
    setNdc(cx, cy);
    ray.setFromCamera(ndc, camera);
    const objs = [];
    for (const j of jerseys) {
      if (j.state !== 'ok' || j.mode === 'fly') continue;
      objs.push(...j.hit);
      if (j.mode === 'hand') objs.push(j.slot);
    }
    return ray.intersectObjects(objs, false)[0]?.object.userData || null;
  }

  const wpp = () => (2 * halfW) / (canvas.clientWidth || 1);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || drag) return; // ignora o segundo dedo
    drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, lt: performance.now(), moved: 0 };
    vel = 0; yawV = 0; goal = null;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY };
    if (!drag) return;
    drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
    const now = performance.now(), dt = Math.max(1, now - drag.lt) / 1000;
    const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
    if (insp) {
      yaw += dx * 0.009;
      pitch = Math.max(-0.35, Math.min(0.35, pitch + dy * 0.004)); // X limitado a +-20 graus
      yawV = yawV * 0.5 + ((dx * 0.009) / dt) * 0.5;
    } else {
      const d = -dx * wpp();
      camX += d; clampX();
      vel = vel * 0.5 + (d / dt) * 0.5;
    }
    drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
  });
  const end = (e, cancelled) => {
    if (!drag) return;
    const d = drag; drag = null;
    const stale = rm || performance.now() - d.lt > 80;
    if (stale) { vel = 0; yawV = 0; }
    if (d.moved >= 6 || cancelled || insp) return;
    const ud = pick(e.clientX, e.clientY);
    if (!ud) return;
    if (ud.slot) release(ud.slot);
    else if (ud.j.mode === 'hand') window.dispatchEvent(new CustomEvent('jersey:inspect', { detail: { id: ud.j.p.id } }));
    else if (ud.j.mode === 'rod') grab(ud.j);
  };
  canvas.addEventListener('pointerup', (e) => end(e, false));
  canvas.addEventListener('pointercancel', (e) => end(e, true));
  canvas.addEventListener('pointerleave', () => { mouse = null; });

  function nudge(amount) {
    goal = null;
    if (rm) { camX += amount * 0.01; clampX(); } else vel += amount * 0.03;
  }
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (insp) return;
    const k = e.deltaMode === 1 ? 16 : 1;
    nudge((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k);
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    if (insp) { e.preventDefault(); if (rm) yaw += dir * Math.PI / 8; else yawV += dir * 3.5; }
    else nudge(dir * 100);
  });

  // ---- fisica ----
  // mola de Apple: response (s) + damping ratio
  const spring = (j, key, target, h, r, z) => {
    if (rm) { j.s[key] = target; j.v[key] = 0; return; }
    const k = (TAU / r) ** 2, c = (4 * Math.PI * z) / r;
    j.v[key] += (k * (target - j.s[key]) - c * j.v[key]) * h;
    j.s[key] += j.v[key] * h;
  };
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

  // ---- loop ----
  let last = performance.now(), pumpT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;

    if (!insp) {
      if (goal !== null && !drag) {
        camX += (goal - camX) * (rm ? 1 : 1 - Math.exp(-dt * 4));
        if (Math.abs(goal - camX) < 0.005) goal = null;
      }
      if (!drag && vel) {
        camX += vel * dt;
        vel *= Math.exp(-4 * dt);
        if (Math.abs(vel) < 0.01) vel = 0;
        clampX();
      }
    } else if (!drag && !rm && yawV) {
      yaw += yawV * dt;
      yawV *= Math.exp(-2.2 * dt);
      if (Math.abs(yawV) < 0.01) yawV = 0;
    }
    camera.position.set(camX, camY, camZ);
    back.position.x = camX;
    backTex.offset.x = (PARALLAX * camX) / BACK_T;
    key.position.set(camX + 1.5, 4.5, 5); key.target.position.set(camX, 1.4, 0); key.target.updateMatrixWorld();
    timeU.value = rm ? 0 : t;

    pumpT -= dt;
    if (pumpT <= 0) { pumpT = 0.15; pump(); }

    // hover: a camisola sob o rato abre para a frente e leva um empurrao
    let hovNow = null, hk = null;
    if (mouse && !drag && !insp) {
      const ud = pick(mouse.x, mouse.y);
      hk = ud ? (ud.slot || ud.j) : null;
      hovNow = ud?.j?.mode === 'rod' ? ud.j : null;
      canvas.style.cursor = ud ? 'pointer' : '';
    } else if (!mouse || insp) canvas.style.cursor = insp ? (drag ? 'grabbing' : 'grab') : '';
    if (!hk && kb && !insp) { hk = kb; if (kb.mode === 'rod') hovNow = kb; }
    if (hk !== hovKey) {
      if (hk && !rm) { hk.azv += (mouse && hov && hov.x0 > hk.x0 ? -1 : 1) * 1.1; hk.axv += 0.7; }
      hovKey = hk;
    }
    hov = hovNow;

    ins += ((insp ? 1 : 0) - ins) * (rm ? 1 : 1 - Math.exp(-dt * 7));
    // veu fica entre a camisola e o varao (camisolas rodadas chegam a z~0.32)
    const Di = Math.min(camZ - 0.5, Math.max(1.85, 0.78 / (0.85 * 2 * tanHalf * aspect)));
    veil.material.opacity = ins * 0.92;
    veil.visible = ins > 0.002;
    veil.position.set(camX, camY, camZ - Di - 0.15);
    veil.scale.set(8, 8, 1);
    stKey.intensity = 3.2 * ins; stRim.intensity = 2.4 * ins;
    stKey.position.set(camX - 1.6, camY + 1.6, camZ + 0.6); stKey.target.position.set(camX, camY, camZ - Di);
    stRim.position.set(camX + 1.4, camY + 1.2, camZ - Di - 1.8); stRim.target.position.copy(stKey.target.position);
    stKey.target.updateMatrixWorld(); stRim.target.updateMatrixWorld();

    // mao: ganchos juntos num ponto, camisolas em leque (comprime a partir de 5)
    const hd = HAND_D + ins * 1.6, hh = tanHalf * hd, hs = 0.5 * hh, n = hand.length, per = n < 5 ? 0.26 : 1.0 / (n - 1);
    const gx = camX + (mobile ? 0 : 0.6) * hh * aspect, gy = camY + (mobile ? -0.12 : -0.28) * hh + (rm ? 0 : Math.sin(t * 1.4) * 0.006 * hh);

    const subs = Math.ceil(dt / 0.017), h = dt / subs;
    for (const j of jerseys) {
      if (j.state !== 'ok') continue;
      let tx, ty, tz, tRy, tRx = 0, tRz = 0, tS = 1;
      if (j === insp) { tx = camX; ty = camY + 0.54; tz = camZ - Di; tRy = yaw; tRx = pitch; }
      else if (j.mode === 'hand') {
        const i = hand.indexOf(j), c = i - (n - 1) / 2;
        tx = gx + c * 0.16 * hs; ty = gy; tz = camZ - hd + i * 0.05 * hs;
        tRy = 0.3 - c * 0.12; tRz = c * per; tS = hs;
      } else if (j.mode === 'rod') {
        let off = 0;
        if (hov && hov !== j && hov.si === j.si) { const d = j.ii - hov.ii; off = Math.sign(d) * 0.17 * Math.exp(-(Math.abs(d) - 1) * 0.8); }
        tx = j.x0 + off; ty = ROD_Y + 0.025; tz = 0; tRy = j === hov ? RY_HOV : j.ry;
      }

      if (j.mode === 'fly') {
        const f = j.fly;
        f.t += dt;
        const p = Math.min(1, Math.max(0, f.t / 0.6)), e = ease(p);
        setNdc(f.x, f.y);
        tmp.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize();
        tmp.multiplyScalar(1.2 / -tmp.z).add(camera.position);
        j.s.x = f.fx + (tmp.x - f.fx) * e;
        j.s.y = f.fy + (tmp.y - f.fy) * e + Math.sin(p * Math.PI) * 0.1;
        j.s.z = f.fz + (tmp.z - f.fz) * e;
        j.s.sc = f.sc * (1 - 0.88 * e);
        j.s.rz = e * 0.6;
        if (p >= 1) toRod(j);
      } else {
        for (let k = 0; k < subs; k++) {
          spring(j, 'x', tx, h, 0.42, 0.82); spring(j, 'y', ty, h, 0.42, 0.82); spring(j, 'z', tz, h, 0.42, 0.9);
          spring(j, 'ry', tRy, h, j === insp ? 0.14 : 0.45, 0.8); spring(j, 'rx', tRx, h, 0.2, 1);
          spring(j, 'rz', tRz, h, 0.4, 0.8); spring(j, 'sc', tS, h, 0.4, 0.9);
        }
      }

      // pendulo no gancho: aceleracao do cabide + deslize do varao + empurroes
      if (rm) { j.az = j.ax = j.azv = j.axv = 0; j.sp = j.spv = 0; }
      else {
        const accX = (j.v.x - j.pvx) / dt, accZ = (j.v.z - j.pvz) / dt;
        const slide = j.mode === 'rod' ? vel * 0.5 : 0;
        for (let k = 0; k < subs; k++) {
          j.azv += (-30 * j.az - 1.7 * j.azv - accX * 0.3 + slide) * h; j.az += j.azv * h;
          j.axv += (-30 * j.ax - 1.7 * j.axv + accZ * 0.3) * h; j.ax += j.axv * h;
          // tecido atrasa-se a rodar: mola sub-amortecida que segue a velocidade angular
          const tgt = Math.max(-0.18, Math.min(0.18, -j.v.ry * 0.05));
          j.spv += (((TAU / 0.45) ** 2) * (tgt - j.sp) - ((4 * Math.PI * 0.35) / 0.45) * j.spv) * h; j.sp += j.spv * h;
        }
        j.az = Math.max(-0.5, Math.min(0.5, j.az)); j.ax = Math.max(-0.5, Math.min(0.5, j.ax));
      }
      j.pvx = j.v.x; j.pvz = j.v.z;

      j.g.position.set(j.s.x, j.s.y, j.s.z);
      j.g.rotation.set(j.s.rx, j.s.ry, j.s.rz);
      j.g.scale.setScalar(Math.max(0.01, j.s.sc));
      j.pivot.rotation.set(j.ax, 0, j.az);
      j.u.uLag.value.set(-j.azv * 0.03, 0, j.axv * 0.03);
      j.u.uSpin.value = j.sp;
      j.blob.material.opacity += ((j.mode === 'rod' ? 0.22 : 0) - j.blob.material.opacity) * Math.min(1, dt * 6);

      // LOD: longe da camara -> sem dobras (outra variante do programa, ja em cache)
      const far = j.mode === 'rod' && Math.abs(j.s.x - camX) > halfW + (j.flat ? 0.3 : 0.6);
      if (far !== j.flat) {
        j.flat = far;
        for (const m of j.mats) { m.defines = far ? { NO_FOLD: '' } : {}; m.needsUpdate = true; }
      }
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
}
