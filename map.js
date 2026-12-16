// Mapa 3D a preto e branco dos pontos de entrega (MapLibre GL 4 + pins three.js em custom layer).
// Uso: import { initMap } from './map.js'; initMap(document.getElementById('mapa'));
const MAPLIBRE = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl';
const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';

// PROVISÓRIO: centros aproximados de cada zona; afinar com o ponto de encontro real.
const POINTS = [
  { name: 'Camarate', lngLat: [-9.1286, 38.8036] },
  { name: 'Lumiar', lngLat: [-9.1602, 38.7710] },
  { name: 'Odivelas', lngLat: [-9.1830, 38.7930] },
];
const CENTER = [-9.1573, 38.7892];
const PIN_PX = 72;       // altura do pin no ecrã; ~150 m reais seriam ilegíveis à escala da cidade (shortcut: tamanho em px, não em metros)
const STAGGER = 0.45;    // s entre pins
const FALL = 0.6;        // s de queda
const BEARING0 = -20, BEARING1 = -5, PITCH0 = 50, PITCH1 = 60;

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = t => 1 - (1 - t) ** 3;

const loadCss = href => new Promise((ok, ko) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href, onload: ok, onerror: ko });
  document.head.append(l);
});
const loadJs = src => new Promise((ok, ko) => {
  if (window.maplibregl) return ok();
  document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: ko }));
});

// Estilo OpenFreeMap -> escala de cinzentos pura, sem POIs, edifícios extrudidos.
function monochrome(style) {
  const grey = id => {
    if (/^water/.test(id)) return '#121212';
    if (/motorway_inner/.test(id)) return '#9a9a9a';
    if (/motorway_casing|major_casing/.test(id)) return '#080808';
    if (/major_inner/.test(id)) return '#5a5a5a';
    if (/subtle/.test(id)) return '#2a2a2a';
    if (/minor/.test(id)) return '#363636';
    if (/path/.test(id)) return '#222';
    if (/railway/.test(id)) return '#1d1d1d';
    if (/runway|aeroway/.test(id)) return '#262626';
    if (/wood|park/.test(id)) return '#101010';
    if (/residential/.test(id)) return '#090909';
    return '#1a1a1a';
  };
  delete style.sources.ne2_shaded;
  const hide = /poi|oneway|boundary|ice|glacier|pier|state|country|highway_name|^building$/;
  style.layers = style.layers.filter(l => l.type !== 'raster' && !hide.test(l.id));
  for (const l of style.layers) {
    l.paint = l.paint || {};
    if (l.type === 'background') l.paint['background-color'] = '#060606';
    else if (l.type === 'fill') l.paint['fill-color'] = grey(l.id), l.paint['fill-outline-color'] = grey(l.id), delete l.paint['fill-pattern'];
    else if (l.type === 'line') l.paint['line-color'] = grey(l.id);
    else if (l.type === 'symbol') {
      l.paint['text-color'] = '#8a8a8a';
      l.paint['text-halo-color'] = '#050505';
      l.paint['text-halo-width'] = 1.2;
      l.paint['text-opacity'] = 0.75;
      delete l.paint['icon-color'];
    }
  }
  const firstSymbol = style.layers.findIndex(l => l.type === 'symbol');
  const h = ['*', 1.8, ['coalesce', ['get', 'render_height'], 6]]; // exagero vertical p/ ler à escala da cidade
  style.layers.splice(firstSymbol < 0 ? style.layers.length : firstSymbol, 0, {
    id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 12,
    paint: {
      'fill-extrusion-height': h,
      'fill-extrusion-base': ['*', 1.8, ['coalesce', ['get', 'render_min_height'], 0]],
      'fill-extrusion-color': ['interpolate', ['linear'], h, 0, '#1b1b1b', 50, '#343434', 160, '#5e5e5e', 360, '#8c8c8c'],
      'fill-extrusion-opacity': 0.9,
      'fill-extrusion-vertical-gradient': true,
    },
  });
  style.light = { anchor: 'viewport', color: '#ffffff', intensity: 0.4, position: [1.2, 200, 45] };
  return style;
}

function radialTexture(THREE, draw) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

async function build(container) {
  const [, THREE, { GLTFLoader }] = await Promise.all([
    Promise.all([loadCss(MAPLIBRE + '.css'), loadJs(MAPLIBRE + '.js')]),
    import('three'), import('three/addons/loaders/GLTFLoader.js'),
  ]);
  const [style, gltf] = await Promise.all([
    fetch(STYLE_URL).then(r => r.json()),
    new GLTFLoader().loadAsync(new URL('models/pin.glb', import.meta.url).href),
  ]);

  container.classList.add('mr-map');
  const glDiv = Object.assign(document.createElement('div'), { className: 'mr-map__gl' });
  const labelsDiv = Object.assign(document.createElement('div'), { className: 'mr-map__labels' });
  container.append(glDiv, labelsDiv);

  const coarse = matchMedia('(pointer: coarse)').matches;
  const W = container.clientWidth || innerWidth;
  const zoom = 0.6 + Math.max(10.8, Math.min(13.4, Math.log2(0.5 * W * 61000 / 4700))); // +0.6: mais perto para os prédios 3D se lerem
  const map = new maplibregl.Map({
    container: glDiv, style: monochrome(style), center: CENTER, zoom, pitch: reduced ? PITCH1 : PITCH0,
    bearing: reduced ? BEARING1 : BEARING0, minZoom: 10.5, maxZoom: 16, maxPitch: 70,
    scrollZoom: false, cooperativeGestures: coarse, attributionControl: false, antialias: true,
    locale: { 'CooperativeGesturesHandler.MobileMessage': 'Usa dois dedos para mover o mapa' },
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true }));

  // ---- estado de animação ----
  let t0 = null, visible = false;
  const state = { started: false };
  const start = () => {
    if (state.started) return;
    state.started = true; t0 = performance.now();
    if (!reduced) map.easeTo({ bearing: BEARING1, pitch: PITCH1, duration: 3400, easing: ease });
    map.triggerRepaint();
  };
  const sectionIO = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && e.intersectionRatio >= 0.5) start();
    if (visible) map.triggerRepaint();
  }, { threshold: [0, 0.5] });
  sectionIO.observe(container);

  // ---- three.js ----
  const origin = maplibregl.MercatorCoordinate.fromLngLat(CENTER, 0);
  const s = origin.meterInMercatorCoordinateUnits();
  const merc = POINTS.map(p => maplibregl.MercatorCoordinate.fromLngLat(p.lngLat, 0));

  const scene = new THREE.Scene(), camera = new THREE.Camera();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(-1, -1.4, 2); scene.add(sun);

  const bbox = new THREE.Box3().setFromObject(gltf.scene);
  const unit = 1 / (bbox.max.y - bbox.min.y); // modelo normalizado a altura 1
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x1c1c1c, roughness: 0.38 });
  const glow = radialTexture(THREE, g => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,.5)'); r.addColorStop(0.45, 'rgba(255,255,255,.14)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const ringTex = radialTexture(THREE, g => {
    const r = g.createRadialGradient(64, 64, 40, 64, 64, 62);
    r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.75, 'rgba(255,255,255,.9)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const flat = (tex, blending) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const planeGeo = new THREE.PlaneGeometry(2, 2);

  const pins = POINTS.map((p, i) => {
    const root = new THREE.Group(), spin = new THREE.Group(), lean = new THREE.Group(), body = gltf.scene.clone(true);
    body.traverse(o => { if (o.isMesh) { o.material = pinMat; o.frustumCulled = false; } });
    body.rotation.x = Math.PI / 2; body.scale.setScalar(unit); // glTF Y-up -> Z-up local
    lean.add(body); spin.add(lean); root.add(spin);
    const halo = new THREE.Mesh(planeGeo, flat(glow, THREE.AdditiveBlending));
    const ring = new THREE.Mesh(planeGeo, flat(ringTex, THREE.AdditiveBlending));
    halo.frustumCulled = ring.frustumCulled = false; halo.renderOrder = 1; ring.renderOrder = 2;
    root.position.set((merc[i].x - origin.x) / s, -(merc[i].y - origin.y) / s, 0);
    halo.position.copy(root.position); ring.position.copy(root.position);
    scene.add(root, halo, ring);
    const label = Object.assign(document.createElement('div'), { className: 'mr-map__label' });
    label.innerHTML = `<span>${p.name}</span>`;
    labelsDiv.append(label);
    return { root, spin, lean, halo, ring, label, merc: merc[i] };
  });

  const renderer = { r: null };
  const metersPerPx = () => 78271.517 * Math.cos(CENTER[1] * Math.PI / 180) / 2 ** map.getZoom();

  map.on('load', () => map.addLayer({
    id: 'pins', type: 'custom', renderingMode: '3d',
    onAdd(_, gl) {
      renderer.r = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      renderer.r.autoClear = false;
    },
    render(gl, args) {
      const M = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args;
      const r = renderer.r, cv = map.getCanvas(), now = performance.now();
      const pinH = PIN_PX * metersPerPx();
      let animating = false;
      pins.forEach((p, i) => {
        const t = !state.started ? -1 : reduced ? 99 : (now - t0) / 1000 - i * STAGGER;
        let z = 0, show = t >= 0, sq = 1, u = t - FALL;
        if (t < FALL) z = pinH * 9 * (1 - (t / FALL) ** 2);
        else if (u < 0.3) z = 0.18 * pinH * (1 - (u / 0.15 - 1) ** 2);
        else if (u < 0.48) z = 0.05 * pinH * (1 - ((u - 0.3) / 0.09 - 1) ** 2);
        if (u >= 0 && u < 0.12) sq = 1 - 0.14 * (1 - u / 0.12);
        if (t < FALL + 1.3 && state.started && !reduced) animating = true;
        p.root.visible = show; p.root.scale.set(pinH, pinH, pinH * sq); p.root.position.z = z;
        p.lean.rotation.x = u > 0 ? 0.1 : 0; // inclinação leve: sem ela a rotação de um sólido de revolução não se vê
        p.spin.rotation.z = reduced ? 0 : Math.max(0, u) * 0.55;
        const gp = p.root.position;
        p.halo.visible = show; p.halo.position.set(gp.x, gp.y, 0); p.halo.scale.setScalar(pinH * (0.5 + 0.12 * Math.max(0, 1 - z / (pinH * 9))));
        p.halo.material.opacity = Math.max(0, 1 - z / (pinH * 3));
        const w = u / 1.2, wave = show && u >= 0 && w < 1 && !reduced;
        p.ring.visible = wave;
        if (wave) { p.ring.position.set(gp.x, gp.y, 0); p.ring.scale.setScalar(pinH * (0.3 + 2.6 * ease(w))); p.ring.material.opacity = 0.85 * (1 - w); }
        // label HTML acompanha a cabeça do pin (projeção com o mesmo matrix)
        const lz = (z + pinH * 1.15) * s, x = p.merc.x, y = p.merc.y;
        const cx = M[0] * x + M[4] * y + M[8] * lz + M[12], cy = M[1] * x + M[5] * y + M[9] * lz + M[13], cw = M[3] * x + M[7] * y + M[11] * lz + M[15];
        const px = (cx / cw + 1) / 2 * cv.clientWidth, py = (1 - cy / cw) / 2 * cv.clientHeight;
        p.label.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
        p.label.style.opacity = show && cw > 0 ? Math.max(0, Math.min(1, (u + 0.05) / 0.3)).toFixed(2) : 0;
      });
      const m = new THREE.Matrix4().fromArray(M);
      const l = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z).scale(new THREE.Vector3(s, -s, s));
      camera.projectionMatrix = m.multiply(l);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      r.setSize(cv.width, cv.height, false);
      r.resetState();
      r.render(scene, camera);
      r.resetState();
      if (visible && state.started && !reduced) map.triggerRepaint(); // rotação contínua só com a secção visível
      else if (animating) map.triggerRepaint();
    },
  }));

  map.on('error', e => console.warn('mapa:', e.error && e.error.message));
  container._map = map; // para depuração
  if (reduced) start();
  return map;
}

export function initMap(container) {
  let booted = false;
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting || booted) return;
    booted = true; io.disconnect();
    build(container).catch(err => { console.warn('mapa indisponível', err); container.classList.add('mr-map--off'); });
  }, { rootMargin: '400px' });
  io.observe(container);
}
