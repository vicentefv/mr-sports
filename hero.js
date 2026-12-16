// Hero "a bola que se desmonta" — bola P&B sob um holofote; com o scroll os gomos voam,
// a meio do voo cada um vira uma camisola da loja, a nuvem de camisolas orbita e no fim
// voltam a ser gomos e a bola fecha-se, agora a cores.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const FLOOR_Y = -1.6; // bola de raio 1 pousa no chão quando desce 0.6
const GOLD = '#c9a14a';
// vermelho, azul, verde, amarelo, listado P&B, grená, celeste, laranja, roxo, dourado
const KITS = ['#c8102e', '#1e3c9e', '#0a7a3d', '#f4c300', 'stripe', '#6d1a36', '#6cabdd', '#f36c21', '#5a2d82', GOLD];
const WHITE = new THREE.Color(1, 1, 1);

const sm = (a, b, x) => {
  x = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const elastic = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * 2.0944) + 1);

const HAZE_VS = /* glsl */ `
uniform float uLen;
varying float vH;
varying float vEdge;
void main() {
  vH = -position.y / uLen;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const HAZE_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vH;
varying float vEdge;
void main() {
  // feixe denso no meio e junto ao holofote, some nas bordas e perto do chão
  float a = pow(vEdge, 3.0) * pow(1.0 - vH, 1.5);
  gl_FragColor = vec4(uColor * a * uOpacity * 0.25, 1.0);
}`;

// Ondulação de tecido: peso = distância à gola (y=0 → preso, bainha y=-1 → solta).
// As normais seguem a derivada do deslocamento para as dobras apanharem luz.
const CLOTH_HEAD = /* glsl */ `
uniform float uTime;
uniform float uAmp;
uniform float uSeed;
float clothPh() { return uTime * 1.6 + uSeed; }
`;
const CLOTH_NORMAL = /* glsl */ `
  float cw = clamp(-position.y, 0.0, 1.0);
  float cph = clothPh();
  float wx = sin(position.x * 5.0 + cph) * 0.06 + sin(position.y * 7.0 - cph * 1.3) * 0.04;
  vec2 cd = uAmp * vec2(cw * cos(position.x * 5.0 + cph) * 0.3,
                        -wx + cw * cos(position.y * 7.0 - cph * 1.3) * 0.28);
  objectNormal = normalize(objectNormal - vec3(cd * objectNormal.z, 0.0));
`;
const CLOTH_VERTEX = /* glsl */ `
  transformed.z += uAmp * cw * wx;
  transformed.x += uAmp * cw * cw * sin(cph * 0.7 + position.y * 3.0) * 0.05;
`;

function clothMat(map, u) {
  const m = new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.85,
    sheen: 1,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0x6a6a6a),
    alphaTest: 0.35,
  });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSide;\n' + CLOTH_HEAD)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvSide = normal.z;\n' + CLOTH_NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + CLOTH_VERTEX);
    // profundidade de campo barata: as de trás leem um mipmap mais baixo (desfocadas)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBlur;\nvarying float vSide;\nuniform vec3 uSide;')
      // faces laterais: cor media da camisola em vez da foto esticada (e sem buracos do alphaTest)
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor *= texture2D(map, vMapUv, uBlur);\n#endif\n{ float sd = 1.0 - smoothstep(0.3, 0.6, abs(vSide)); diffuseColor.rgb = mix(diffuseColor.rgb, uSide, sd); diffuseColor.a = mix(diffuseColor.a, 1.0, sd); }');
  };
  return m;
}

// cor média (pesada pelo alfa) da foto, mais saturada: o gomo volta com a cor da camisola
function kitColor(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let r = 0, gr = 0, b = 0, w = 0;
  for (let k = 0; k < d.length; k += 4) {
    const a = d[k + 3] / 255;
    r += d[k] * a; gr += d[k + 1] * a; b += d[k + 2] * a; w += a;
  }
  if (!w) return null;
  const col = new THREE.Color().setRGB(r / w / 255, gr / w / 255, b / w / 255, THREE.SRGBColorSpace);
  const hsl = col.getHSL({});
  return col.setHSL(hsl.h, Math.min(1, hsl.s * 1.5), THREE.MathUtils.clamp(hsl.l, 0.22, 0.6));
}

function panelLook(i) {
  const kit = KITS[(i * 7) % KITS.length]; // 7 é primo com 10: cores espalhadas pela bola
  const mat = new THREE.MeshPhysicalMaterial({
    color: i < 12 ? 0x161616 : 0xefece4, // 0–11 são os pentágonos pretos
    roughness: i < 12 ? 0.5 : 0.55,
    clearcoat: 0.3,
    clearcoatRoughness: 0.45,
    side: THREE.DoubleSide, // as costas dos gomos ficam à vista na explosão
  });
  const to = new THREE.Color(kit === 'stripe' ? '#f2f2f2' : kit);
  mat.emissive.copy(to);
  mat.emissiveIntensity = 0;
  let stripe = null;
  if (kit === 'stripe') {
    stripe = { value: 0 };
    mat.onBeforeCompile = (s) => {
      s.uniforms.uStripe = stripe;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nuniform float uStripe;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float st = step(0.5, fract(vLocal.x * 7.0)) * uStripe;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), st);
          totalEmissiveRadiance *= 1.0 - st;`);
    };
  }
  return { mat, from: mat.color.clone(), to, stripe, metal: kit === GOLD ? 0.4 : 0 };
}

// Reserva se o ball.glb faltar: icosaedro truncado (12 pentágonos + 20 hexágonos), gomos almofadados.
function fallbackBall() {
  const P = (1 + Math.sqrt(5)) / 2;
  const V = [];
  for (const a of [-1, 1]) for (const b of [-P, P])
    V.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a));
  const edge = (i, j) => Math.abs(V[i].distanceTo(V[j]) - 2) < 1e-3;
  const corners = [];
  const centers = V.map((v) => [v.clone().normalize(), 5]);
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) {
    if (!edge(i, j)) continue;
    corners.push(V[i].clone().lerp(V[j], 1 / 3).normalize(), V[i].clone().lerp(V[j], 2 / 3).normalize());
    for (let k = j + 1; k < 12; k++)
      if (edge(i, k) && edge(j, k)) centers.push([V[i].clone().add(V[j]).add(V[k]).normalize(), 6]);
  }
  return centers.map(([n, k], idx) => {
    const t1 = new THREE.Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const t2 = new THREE.Vector3().crossVectors(n, t1);
    const ang = (v) => Math.atan2(v.dot(t2), v.dot(t1));
    const ring = corners.slice().sort((a, b) => b.dot(n) - a.dot(n)).slice(0, k).sort((a, b) => ang(a) - ang(b));
    const at = (v, f, r) => n.clone().lerp(v, f).normalize().multiplyScalar(r).sub(n);
    // centro, anel do meio na esfera, borda recolhida (faz a costura entre gomos)
    const pts = [new THREE.Vector3(), ...ring.map((v) => at(v, 0.6, 1)), ...ring.map((v) => at(v, 0.94, 0.975))];
    const index = [];
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      index.push(0, 1 + i, 1 + j, 1 + i, 1 + k + i, 1 + k + j, 1 + i, 1 + k + j, 1 + j);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo);
    mesh.name = `panel_${String(idx).padStart(2, '0')}`;
    mesh.position.copy(n);
    return mesh;
  });
}

export function initHero(section, canvas) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobileMq = matchMedia('(max-width: 700px)');
  const mobile = mobileMq.matches;
  const copies = [...section.querySelectorAll('.hero-copy[data-step]')];
  const MAX_JERSEYS = mobile ? 12 : 23;
  const JS = mobile ? 1.3 : 1.15; // altura da camisola na nuvem (a bola tem diâmetro 2)

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x050505);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x050505, 0.05);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.12; // só para dar brilho aos pretos e ao dourado; quem ilumina é o holofote
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);

  const spot = new THREE.SpotLight(0xfff3e2, 140, 0, 0.5, 0.85, 2);
  spot.position.set(0.4, 7.5, 1.2);
  spot.target.position.set(0, FLOOR_Y, 0);
  spot.castShadow = true;
  spot.shadow.mapSize.setScalar(mobile ? 512 : 2048);
  spot.shadow.camera.near = 2;
  spot.shadow.camera.far = 14;
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.02;
  scene.add(spot, spot.target);

  const rim = new THREE.DirectionalLight(0x9db8ff, 0.8);
  rim.position.set(-5, 2.5, -6);
  scene.add(rim);

  // luz de recorte quente para a nuvem de camisolas (só acende enquanto elas flutuam)
  const key = new THREE.DirectionalLight(0xffe6c8, 0);
  key.position.set(4, 3, 7);
  scene.add(key);

  // feixe de luz "volumétrico" barato: cone aditivo a partir do holofote
  const coneLen = spot.position.y - FLOOR_Y;
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { uLen: { value: coneLen }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0xfff1dc) } },
    vertexShader: HAZE_VS,
    fragmentShader: HAZE_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const haze = new THREE.Mesh(
    new THREE.ConeGeometry(Math.tan(0.5) * coneLen * 0.9, coneLen, 64, 1, true).translate(0, -coneLen / 2, 0),
    hazeMat,
  );
  haze.position.copy(spot.position);
  haze.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), spot.target.position.clone().sub(spot.position).normalize());
  scene.add(haze);

  // chão escuro brilhante; no desktop um espelho por baixo dá o reflexo, o chão a 90% deixa-o subtil
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshPhysicalMaterial({ color: 0x0a0a0a, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.3, transparent: !mobile, opacity: mobile ? 1 : 0.9 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  scene.add(floor);

  let mirror = null;
  if (!mobile) {
    mirror = new Reflector(new THREE.PlaneGeometry(40, 40), { color: 0x7f7f7f, textureWidth: 512, textureHeight: 512, clipBias: 0.003 });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = FLOOR_Y - 0.002;
    // o chão e o feixe ficam entre a câmara virtual e a bola: escondê-los só no render do reflexo
    const draw = mirror.onBeforeRender;
    mirror.onBeforeRender = function (...args) {
      floor.visible = haze.visible = false;
      draw.apply(this, args);
      floor.visible = haze.visible = true;
    };
    scene.add(mirror);
  }

  const ball = new THREE.Group();
  scene.add(ball);
  const cloud = new THREE.Group(); // as camisolas vivem aqui, fora da rotação da bola
  scene.add(cloud);
  const panels = [];
  const clock = new THREE.Clock();
  const uTime = { value: 0 };
  let bornAt = -1;
  let anyJersey = false;

  function build(meshes) {
    ball.position.set(0, 0, 0);
    ball.rotation.set(0, 0, 0);
    ball.scale.setScalar(1);
    ball.updateMatrixWorld(true);
    meshes.forEach((mesh, i) => {
      ball.attach(mesh);
      // se o pivot vier na origem da bola em vez do centro do gomo, move-o para o centro
      if (mesh.position.length() < 0.1) {
        mesh.geometry.computeBoundingBox();
        const c = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
        mesh.geometry.translate(-c.x, -c.y, -c.z);
        mesh.position.add(c.multiply(mesh.scale).applyQuaternion(mesh.quaternion));
      }
      const look = panelLook(i);
      mesh.material = look.mat;
      mesh.castShadow = mesh.receiveShadow = true;
      const dir = mesh.position.clone().normalize();
      panels.push({
        mesh,
        ...look,
        base: mesh.position.clone(),
        baseQ: mesh.quaternion.clone(),
        baseS: mesh.scale.clone(),
        dir,
        delay: (1 - dir.y) * 0.125 + Math.random() * 0.1, // os de cima soltam-se primeiro; 0..0.35
        dist: 1.1 + Math.random() * 1.3,
        axis: new THREE.Vector3().randomDirection(),
        spin: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5),
        seed: Math.random() * 6.28,
        e: 0,
        mo: 0,
        jersey: null,
      });
    });
    const size = new THREE.Box3().setFromObject(ball).getSize(new THREE.Vector3());
    ball.scale.setScalar(2 / Math.max(size.x, size.y, size.z)); // garante raio 1 seja qual for a escala exportada
    bornAt = clock.getElapsedTime();
    if (reduced) frame();
    else requestAnimationFrame(() => loadJerseys()); // a bola P&B aparece primeiro, as camisolas chegam depois
  }

  const loader = new GLTFLoader();
  loader
    .loadAsync('models/ball.glb')
    .then((gltf) => {
      const meshes = [];
      gltf.scene.traverse((o) => {
        const m = /^panel_(\d+)/.exec(o.name);
        if (o.isMesh && m) meshes[+m[1]] = o;
      });
      if (meshes.filter(Boolean).length !== 32) throw new Error('ball.glb sem os 32 gomos');
      gltf.scene.updateMatrixWorld(true);
      build(meshes);
    })
    .catch((err) => {
      console.warn('hero: a usar bola de reserva', err);
      build(fallbackBall());
    });

  // --- camisolas: products.csv (ativo=sim) → models/jerseys/<id>.glb + fotos frente/costas ---
  async function texture(url, back) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    const opts = { premultiplyAlpha: 'none' };
    if (mobile) Object.assign(opts, { resizeHeight: 512, resizeQuality: 'high' });
    const tex = new THREE.Texture(await createImageBitmap(await res.blob(), opts));
    tex.flipY = false; // UV em convenção glTF
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    if (back) {
      tex.repeat.x = -1; // as costas veem-se por trás: u espelhado
      tex.offset.x = 1;
    }
    tex.needsUpdate = true;
    return tex;
  }

  // gomos de destino bem espalhados: pentágonos primeiro, depois o hexágono mais longe dos já escolhidos
  function spreadPanels(n) {
    const pick = [];
    for (let i = 0; i < Math.min(12, n); i++) pick.push(i);
    while (pick.length < n) {
      let best = -1, bd = -1;
      for (let i = 12; i < panels.length; i++) {
        if (pick.includes(i)) continue;
        const d = Math.min(...pick.map((j) => panels[i].dir.distanceTo(panels[j].dir)));
        if (d > bd) { bd = d; best = i; }
      }
      pick.push(best);
    }
    return pick;
  }

  async function loadJersey(id, pn, i) {
    const [gltf, front] = await Promise.all([loader.loadAsync(`models/jerseys/${id}.glb`), texture(`img/yupoo/${id}.webp`)]);
    const back = await texture(`img/yupoo/${id}_back.webp`, true).catch(() => {
      const t = front.clone();
      t.repeat.x = -1;
      t.offset.x = 1;
      return t;
    });
    const kc = kitColor(front.image);
    const u = { uTime, uAmp: { value: 1 }, uSeed: { value: i * 1.7 }, uBlur: { value: 0 }, uSide: { value: kc ? kc.clone().multiplyScalar(0.75) : new THREE.Color(0x222222) } };
    const mats = [];
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material = clothMat(o.material?.name === 'back' ? back : front, u);
      o.castShadow = !mobile;
      mats.push(o.material);
    });
    const inner = gltf.scene;
    inner.position.y = 0.5; // gola em y=0, altura 1: o centro da camisola fica no pivô
    inner.scale.z = 0.45; // camisola pendurada e fina, nao uma almofada
    const pivot = new THREE.Group();
    pivot.add(inner);
    pivot.visible = false;
    cloud.add(pivot);
    if (kc) pn.to.copy(kc);
    if (pn.stripe) pn.stripe = (pn.stripe.value = 0, null);
    const r = (mobile ? 0.8 : 1) * (1.5 + (i % 3) * 0.85) + Math.random() * 0.3;
    pn.jersey = {
      pivot,
      mats,
      u,
      born: clock.elapsedTime,
      // posição na nuvem: ângulo de ouro → espalhadas sem se empilharem
      slot: { a: i * 2.39996, r, y: -0.5 + ((i * 0.618) % 1) * 1.7, seed: i * 1.7, spin: (i % 2 ? 1 : -1) * (0.22 + (i % 5) * 0.05) },
    };
    anyJersey = true;
  }

  async function loadJerseys() {
    let ids;
    try {
      const res = await fetch('products.csv');
      if (!res.ok) throw new Error(`products.csv ${res.status}`);
      // id é a 1.ª coluna e ativo a última; as do meio podem ter vírgulas entre aspas ("16,50")
      ids = (await res.text()).trim().split(/\r?\n/).slice(1)
        .map((l) => l.split(','))
        .filter((f) => /^"?\s*s/i.test(f.at(-1).trim()))
        .map((f) => f[0].replace(/"/g, '').trim())
        .slice(0, Math.min(MAX_JERSEYS, panels.length));
    } catch (err) {
      console.warn('hero: sem catálogo, ficam os gomos', err);
      return;
    }
    const order = spreadPanels(ids.length);
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const i = next++;
        await loadJersey(ids[i], panels[order[i]], i).catch((err) => console.warn('hero: camisola', ids[i], err));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  // --- scroll, ponteiro, texto ---
  let target = reduced ? 0.15 : 0; // reduzido: bola montada e já com exposição total
  let p = target;
  let spinA = 0;
  let step = -1;
  const ptr = new THREE.Vector2();
  const ptrS = new THREE.Vector2();
  const q = new THREE.Quaternion();
  const look = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  if (reduced) {
    section.classList.add('hero--static'); // o CSS pode empilhar as camadas com isto
    for (const el of copies) Object.assign(el.style, { opacity: 1, visibility: 'visible', transform: 'none' });
  } else {
    const ST = window.ScrollTrigger;
    if (window.gsap && ST) {
      gsap.registerPlugin(ST);
      const st = ST.create({ trigger: section, start: 'top top', end: 'bottom bottom', onUpdate: (s) => (target = s.progress) });
      target = st.progress;
      gsap.set(copies, { autoAlpha: 0, y: 40 });
    } else {
      const onScroll = () => {
        const r = section.getBoundingClientRect();
        target = Math.min(1, Math.max(0, -r.top / (r.height - innerHeight || 1)));
      };
      addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    addEventListener('pointermove', (e) => ptr.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true });
  }

  function showStep(s) {
    for (const el of copies) {
      const k = +el.dataset.step;
      const on = k === s;
      if (window.gsap) {
        gsap.to(el, {
          autoAlpha: on ? 1 : 0,
          y: on ? 0 : k < s ? -40 : 40,
          duration: on ? 0.9 : 0.4,
          delay: on ? 0.15 : 0,
          ease: on ? 'power3.out' : 'power2.in',
          overwrite: true,
        });
      } else {
        el.style.opacity = on ? 1 : 0;
        el.style.visibility = on ? 'visible' : 'hidden';
      }
    }
  }

  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    uTime.value = t;
    p += (target - p) * (1 - Math.exp(-dt * 5)); // scrub suave
    ptrS.lerp(ptr, 1 - Math.exp(-dt * 3));

    if (!reduced) {
      const s = target < 0.15 ? 0 : target < 0.45 ? 1 : target < 0.8 ? 2 : 3;
      if (s !== step) showStep((step = s));
    }

    const intro = sm(0, 0.15, p);
    const ex = sm(0.15, 0.45, p);
    const back = sm(0.8, 0.94, p);
    const drop = sm(0.88, 1, p);
    const dolly = sm(0.45, 0.8, p) - sm(0.8, 0.98, p);
    const loose = ex * (1 - back);
    const float = sm(0.3, 0.48, p) * (1 - sm(0.8, 0.92, p)); // camisolas na nuvem
    const fade = reduced ? 1 : bornAt < 0 ? 0 : sm(0, 1.8, t - bornAt);
    const colorK = sm(0.5, 0.8, p); // escondido na nuvem: os gomos voltam a cores

    // câmara primeiro: a profundidade de campo das camisolas depende dela
    const ang = dolly * 0.75 + ptrS.x * 0.05;
    // em retrato o FOV abre e a nuvem fica minúscula: aproxima a câmara enquanto as camisolas flutuam
    const r = 7 + 1.8 * loose - (camera.aspect < 1 ? 3.2 * float : 0); // recua para a nuvem caber no ecrã
    camera.position.set(Math.sin(ang) * r, 0.45 + dolly * 0.5 + drop * 1.4 + ptrS.y * 0.15, Math.cos(ang) * r);
    look.set(-0.5 * dolly, drop, 0);
    camera.lookAt(look);

    for (const pn of panels) {
      const backStart = (0.35 - pn.delay) * 0.85; // último a sair, primeiro a voltar
      const e = sm(pn.delay, pn.delay + 0.6, ex) * (1 - sm(backStart, backStart + 0.7, back));
      pn.e = e;
      let s = 1;
      let fold = 0;
      if (pn.jersey) {
        // a meio do voo o gomo dobra-se (encolhe e roda) e a camisola nasce do mesmo ponto
        pn.mo = sm(0.35, 0.75, e);
        fold = sm(0, 0.6, pn.mo);
        s = 1 - fold;
      } else if (anyJersey) s = 1 - sm(0.25, 0.65, e); // gomos que sobram desfazem-se
      const flash = Math.sin(Math.PI * fold);
      const c = reduced ? 1 : anyJersey ? colorK : sm(pn.delay + 0.1, pn.delay + 0.65, ex);
      pn.mesh.position.copy(pn.base).addScaledVector(pn.dir, e * pn.dist);
      pn.mesh.position.y += Math.sin(t * 0.7 + pn.seed) * 0.12 * e;
      q.setFromAxisAngle(pn.axis, e * (pn.spin + Math.sin(t * 0.3 + pn.seed) * 0.6) + fold * Math.PI);
      pn.mesh.quaternion.multiplyQuaternions(pn.baseQ, q);
      pn.mesh.scale.copy(pn.baseS).multiplyScalar(Math.max(s, 1e-4));
      pn.mesh.visible = s > 0.002;
      pn.mat.color.lerpColors(pn.from, pn.to, c);
      pn.mat.emissive.copy(pn.to).lerp(WHITE, flash);
      pn.mat.emissiveIntensity = c * (0.06 + 0.2 * e) + flash * 1.4; // clarão da troca
      pn.mat.metalness = pn.metal * c;
      if (pn.stripe) pn.stripe.value = c;
    }

    spinA += dt * (reduced ? 0 : 0.15 + 0.2 * loose);
    ball.rotation.set(0.35 + ptrS.y * 0.12, spinA + p * Math.PI * 2 + ptrS.x * 0.35, 0.1);
    ball.position.set(0, -0.6 * drop + Math.sin(t * 0.8) * 0.05 * (1 - drop) * fade, -0.8 * (1 - intro));
    ball.updateMatrixWorld(true);
    cloud.rotation.set(ptrS.y * 0.06, ptrS.x * 0.18, 0);
    cloud.updateMatrixWorld(true);

    for (const pn of panels) {
      const J = pn.jersey;
      if (!J) continue;
      const grow = sm(0.25, 1, pn.mo);
      const g = elastic(grow) * sm(0, 0.6, t - J.born);
      J.pivot.visible = g > 0.002;
      if (!J.pivot.visible) continue;
      const S = J.slot;
      // parte do gomo (espaço da bola → espaço da nuvem) e vai para a órbita
      v1.copy(pn.mesh.position).applyMatrix4(ball.matrixWorld);
      cloud.worldToLocal(v1);
      const a = S.a + t * 0.05 + p * 1.2;
      v2.set(Math.cos(a) * S.r, S.y + Math.sin(t * 0.6 + S.seed) * 0.1, Math.sin(a) * S.r);
      J.pivot.position.lerpVectors(v1, v2, sm(0.45, 1, pn.e));
      J.pivot.scale.setScalar(g * JS);
      J.pivot.rotation.set(
        Math.sin(t * 0.4 + S.seed) * 0.08,
        S.seed + t * S.spin - (1 - grow) * Math.PI * 1.5,
        Math.sin(t * 0.5 + S.seed) * 0.06,
      );
      // mais longe da câmara = mais escura e desfocada
      v1.copy(J.pivot.position).applyMatrix4(cloud.matrixWorld);
      const k = sm(6, 11.5, v1.distanceTo(camera.position));
      J.u.uBlur.value = k * 2.5;
      J.u.uAmp.value = 0.7 + 0.5 * (1 - grow) + 0.3 * float;
      for (const m of J.mats) m.color.setScalar(1 - 0.7 * k);
    }

    key.intensity = 2.2 * float;
    scene.environmentIntensity = 0.12 + 0.35 * float;
    renderer.toneMappingExposure = 0.05 + fade * (0.65 + 0.35 * intro);
    hazeMat.uniforms.uOpacity.value = fade * (0.5 + 0.5 * intro) * (1 - 0.4 * loose);

    renderer.render(scene, camera);
  }

  function resize() {
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    const pr = Math.min(devicePixelRatio, mobileMq.matches ? 1.5 : 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // em retrato abre o FOV vertical para manter a largura e a bola não ficar cortada
    camera.fov = camera.aspect < 1.2
      ? THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(17.5)) * 1.2) / camera.aspect))
      : 35;
    camera.updateProjectionMatrix();
    mirror?.getRenderTarget().setSize(Math.round(w * pr * 0.5), Math.round(h * pr * 0.5));
    if (reduced) frame();
  }
  addEventListener('resize', resize);
  resize();

  // só renderiza enquanto o hero está à vista; em movimento reduzido renderiza só a pedido
  new IntersectionObserver(([en]) => renderer.setAnimationLoop(en.isIntersecting && !reduced ? frame : null)).observe(section);
}
