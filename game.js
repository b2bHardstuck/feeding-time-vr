import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(0.6);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050706);
scene.fog = new THREE.FogExp2(0x0c120d, 0.05);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 60);
camera.position.set(0, 1.6, 0);
camera.rotation.order = 'YXZ';
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);
addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- loading ----------
let pending = 0, done = 0;
const manager = new THREE.LoadingManager();
manager.onProgress = (_, a, b) => { $('load').textContent = `Loading ${a}/${b}`; };
manager.setURLModifier(u => u.replace(/Models\/gltf\/1k\/([^/]+)\/textures\//, 'Models/jpg/1k/$1/'));
const texLoader = new THREE.TextureLoader(manager);
const gltfLoader = new GLTFLoader(manager);
const PH = 'https://dl.polyhaven.org/file/ph-assets/';
const gltf = url => new Promise(res => gltfLoader.load(url, g => res(g.scene), undefined, e => {
  console.warn('missing', url); const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial()); res(new THREE.Group().add(m));
}));
const model = id => gltf(`${PH}Models/gltf/1k/${id}/${id}_1k.gltf`);

function pbr(id, repeat = 1, extra = {}) {
  const load = (k, srgb) => {
    const t = texLoader.load(`${PH}Textures/jpg/1k/${id}/${id}_${k}_1k.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...[].concat(repeat, repeat).slice(0, 2));
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = load('arm');
  return new THREE.MeshStandardMaterial({
    map: load('diff', true), normalMap: load('nor_gl'), roughnessMap: arm, metalnessMap: arm, aoMap: arm,
    metalness: 1, roughness: 1, ...extra
  });
}

// seamless noise canvas for water normals / grime
function noiseCanvas(n, draw) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), d = g.createImageData(n, n);
  const P = Array.from({ length: 4096 }, () => Math.random());
  const val = (x, y, p) => {
    const i = Math.floor(x), j = Math.floor(y); let f = x - i, h = y - j;
    f *= f * (3 - 2 * f); h *= h * (3 - 2 * h);
    const at = (a, b) => P[((b % p) * 64 + (a % p)) & 4095];
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), f), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), f), h);
  };
  const fbm = (u, v) => val(u * 6, v * 6, 6) * .55 + val(u * 13, v * 13, 13) * .3 + val(u * 31, v * 31, 31) * .15;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.data.set(draw(x / n, y / n, fbm), (y * n + x) * 4);
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// ---------- audio ----------
const listener = new THREE.AudioListener();
camera.add(listener);
const audioLoader = new THREE.AudioLoader();
const G = 'https://actions.google.com/sounds/v1/';
const SFX = {
  hum: 'horror/ambient_hum_pitched', lap: 'water/water_lapping_wind', drain: 'water/storm_drain',
  bubbles: 'water/large_bubbles_surfacing', splash: 'water/rocks_into_water', under: 'water/air_woosh_underwater',
  growl: 'horror/monster_alien_growl_calm', tense: 'horror/monster_alien_growl_tense', attack: 'horror/female_monster_attacking',
  crash: 'impacts/crash_metal_plate_big_room', chew: 'household/meat_preparation', bone: 'horror/pulling_bone_cracks',
  fopen: 'household/fridge_door_swing_open', fclose: 'doors/shutting_refrigerator_door', thud: 'impacts/metal_thud',
  beep: 'alarms/beep_short'
};
const buffers = {};
for (const [k, p] of Object.entries(SFX)) audioLoader.load(`${G}${p}.ogg`, b => buffers[k] = b, undefined, () => console.warn('no sound', k));
for (const k of ['intro', 'feed', 'yum', 'more', 'wrong', 'end', 'wait']) audioLoader.load(`audio/${k}.mp3`, b => buffers['v_' + k] = b);
const live = new Set();
function play(name, { at, vol = 1, loop = false, rate = 1, dur } = {}) {
  const b = buffers[name]; if (!b) return null;
  const a = at ? new THREE.PositionalAudio(listener) : new THREE.Audio(listener);
  a.setBuffer(b); a.setVolume(vol); a.setLoop(loop); a.setPlaybackRate(rate);
  if (at) { a.setRefDistance(2.5); at.add(a); }
  a.play(); live.add(a);
  a.onEnded = () => { a.isPlaying = false; a.removeFromParent(); live.delete(a); };
  if (dur) setTimeout(() => { if (a.isPlaying) { a.stop(); a.removeFromParent(); live.delete(a); } }, dur * 1000);
  return a;
}

// collapse a group into one mesh per material: draw calls decide Quest frame rate
function merge(group, keep = []) {
  group.updateWorldMatrix(true, true);
  const inv = group.matrixWorld.clone().invert(), by = new Map(), gone = [];
  const walk = o => { if (keep.includes(o)) return; if (o.isMesh) { const g = o.geometry.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld)); if (!by.has(o.material)) by.set(o.material, []); by.get(o.material).push(g); gone.push(o); } o.children.forEach(walk); };
  group.children.forEach(walk);
  gone.forEach(o => o.removeFromParent());
  for (const [mat, list] of by) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = m.receiveShadow = true; group.add(m); }
  return group;
}

// ---------- environment ----------
const world = new THREE.Group(); scene.add(world);
const brick = pbr('mossy_brick', [8, 5], { color: 0xc4ccba, side: THREE.BackSide, metalness: 0 });
const vault = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 17, 48, 1, true, -Math.PI / 2, Math.PI), brick);
vault.rotation.x = -Math.PI / 2; vault.position.set(0, -0.2, -5.5); vault.receiveShadow = true; world.add(vault);
function plane(w, h, mat, pos, rx = 0, ry = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.copy(pos); m.rotation.set(rx, ry, 0); m.receiveShadow = true; world.add(m); return m;
}
plane(8, 4.6, pbr('mossy_brick', [4, 2.3], { color: 0x767d70, metalness: 0 }), V(0, 1.6, 3), 0, Math.PI);
plane(8, 4.6, pbr('mossy_brick', [4, 2.3], { color: 0x4a5148, metalness: 0 }), V(0, 1.6, -14));
const floorMat = pbr('concrete_floor_damaged_01', [3, 1.6], { color: 0x8a8d82, metalness: 0, roughness: 0.75 });
const floor = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.6, 3.8), floorMat);
floor.position.set(0, -0.3, 1.1); floor.receiveShadow = true; world.add(floor);
const rust = pbr('rusty_metal_02', 1);
const curb = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.1, 0.14), rust); curb.position.set(0, 0.04, -0.78); curb.receiveShadow = curb.castShadow = true; world.add(curb);
for (const s of [-1, 1]) { // railing with a gap for tipping
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .95, 10), rust); p.position.set(s * (1.05 + i * .75), .47, -.78); p.castShadow = true; world.add(p);
  }
  for (const y of [.55, .93]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, 2.3, 10), rust); r.rotation.z = Math.PI / 2; r.position.set(s * 2.17, y, -.78); world.add(r); }
}
// outflow pipe at the far end
const mouth = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.2, 40, 1, true), pbr('rusty_metal_02', [6, 1], { side: THREE.DoubleSide }));
mouth.rotation.x = Math.PI / 2; mouth.position.set(0, .5, -13.6); world.add(mouth);
plane(3, 3, new THREE.MeshBasicMaterial({ color: 0x010201 }), V(0, .5, -13.9));
for (let i = -3; i <= 3; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, 3, 8), rust); b.position.set(i * .4, .5, -13.1); world.add(b); }
for (let i = 0; i < 6; i++) { // vault ribs
  const rib = new THREE.Mesh(new THREE.TorusGeometry(3.72, .09, 8, 40, Math.PI), pbr('concrete_floor_damaged_01', [10, .3], { color: 0x6d7266, metalness: 0 }));
  rib.position.set(0, -.2, 2.2 - i * 3.1); world.add(rib);
}

// water
const waterNormal = noiseCanvas(256, (u, v, f) => {
  const e = 1 / 256, h = f(u, v), dx = (f((u + e) % 1, v) - h) * 14, dy = (f(u, (v + e) % 1) - h) * 14, l = Math.hypot(dx, dy, 1);
  return [128 - 127 * dx / l, 128 - 127 * dy / l, 128 + 127 / l, 255];
});
const scum = noiseCanvas(256, (u, v, f) => { const s = clamp((f(u, v) - .55) * 5, 0, 1), k = f((u * 3) % 1, (v * 3) % 1); return [22 + s * 45 + k * 12, 30 + s * 48 + k * 14, 14 + s * 14, 255]; });
scum.colorSpace = THREE.SRGBColorSpace; scum.repeat.set(2, 4); waterNormal.repeat.set(3, 6);
const waterU = { uT: { value: 0 }, uC: { value: V(0, 0, -3) }, uA: { value: 0 } };
const waterMat = new THREE.MeshStandardMaterial({ map: scum, normalMap: waterNormal, normalScale: new THREE.Vector2(.35, .35), roughness: .09, metalness: .05, envMapIntensity: 2.2 });
waterMat.onBeforeCompile = s => {
  Object.assign(s.uniforms, waterU);
  s.vertexShader = 'uniform float uT,uA;uniform vec3 uC;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vec3 wp=(modelMatrix*vec4(position,1.)).xyz; float d=distance(wp.xz,uC.xz);
    transformed.z += sin(wp.x*2.1+uT*1.3)*.008+sin(wp.z*2.7-uT)*.008 + uA*sin(d*9.-uT*7.)*exp(-d*.9)*.09;`);
  s.fragmentShader = 'uniform float uT;\n' + s.fragmentShader.replace('#include <normal_fragment_maps>', `
    vec3 n1=texture2D(normalMap,vNormalMapUv+vec2(uT*.012,uT*.02)).xyz*2.-1.;
    vec3 n2=texture2D(normalMap,vNormalMapUv*1.7-vec2(uT*.017,uT*.009)).xyz*2.-1.;
    vec3 mapN=normalize(vec3((n1.xy+n2.xy)*normalScale,n1.z));
    normal=normalize(tbn*mapN);`);
};
const water = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 13.2, 90, 150), waterMat);
water.rotation.x = -Math.PI / 2; water.position.set(0, -.2, -7.4); water.receiveShadow = true; world.add(water);

// lights
scene.add(new THREE.HemisphereLight(0x8fae9a, 0x3a2c1c, 1.3));
const spot = new THREE.SpotLight(0xd9ffd0, 45, 14, 0.62, 0.7, 1.6);
spot.position.set(.6, 3.4, -.9); spot.target.position.set(0, .4, -3.4); spot.castShadow = true;
spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0004; spot.shadow.normalBias = .02; scene.add(spot, spot.target);
const lamps = [];
function lamp(pos, color, power, dist) { const l = new THREE.PointLight(color, power, dist, 1.8); l.position.copy(pos); scene.add(l); lamps.push({ l, power }); return l; }
lamp(V(-.3, 2.6, .5), 0xffb164, 14, 8);
lamp(V(-2.7, 2.2, -4.5), 0xff8a3a, 30, 10);
lamp(V(2.7, 2.2, -8), 0x8fd6b0, 28, 11);

// light shafts + drifting dust + drips
const shaftMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 u;varying vec3 n,e;void main(){u=uv;vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;e=-p.xyz;gl_Position=projectionMatrix*p;}',
  fragmentShader: 'varying vec2 u;varying vec3 n,e;void main(){float f=pow(abs(dot(normalize(n),normalize(e))),2.);gl_FragColor=vec4(.55,.75,.5,f*u.y*u.y*.09);}'
});
for (const [x, z] of [[0, -3.3], [-1.6, -7.5], [1.4, -11]]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(.18, 1.1, 4, 24, 1, true), shaftMat); c.position.set(x, 1.7, z); world.add(c); }
function points(n, box, size, color, opacity) {
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) p.set([rnd(box[0], box[1]), rnd(box[2], box[3]), rnd(box[4], box[5])], i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity, depthWrite: false })); world.add(m); return m;
}
const dust = points(500, [-3, 3, 0, 3.2, -10, 2], .008, 0xcfe0b0, .45);
const drips = points(40, [-2.8, 2.8, 0, 3.2, -10, -1], .018, 0xaec8b8, .8);

// ---------- creature ----------
const beast = new THREE.Group(); scene.add(beast);
const head = new THREE.Group(); beast.add(head);
const neck = []; let jaw; const humps = [], flippers = [], eyes = [];
const eyeLight = new THREE.PointLight(0xffa030, .7, 2.2, 2); head.add(eyeLight); eyeLight.position.set(0, .1, 1.05);
const headPos = V(0, -2, -3.4), headTarget = V(0, -2, -3.4), lookTarget = V(0, 1.5, 0);
let jawOpen = .1, talking = 0;

function crackTexture(img, rustImg) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
  g.drawImage(img, 0, 0, 1024, 1024);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#7f9c90'; g.fillRect(0, 0, 1024, 1024);
  g.globalCompositeOperation = 'source-over';
  const rust = g.createPattern(rustImg, 'repeat');
  for (let i = 0; i < 70; i++) { // flaked paint
    const x = rnd(0, 1024), y = rnd(0, 1024), r = rnd(10, 60); g.beginPath();
    for (let k = 0; k < 14; k++) { const q = r * rnd(.4, 1.2), t = k / 14 * 6.283; g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); }
    g.closePath(); g.fillStyle = rust; g.fill(); g.lineWidth = 3; g.strokeStyle = '#15120c'; g.stroke();
  }
  for (let i = 0; i < 90; i++) { // grime
    const x = rnd(0, 1024), y = rnd(0, 1024), r = rnd(20, 110), q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, '#0c0b06bb'); q.addColorStop(1, '#0c0b0600'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.strokeStyle = '#050403'; g.lineCap = 'round';
  for (let i = 0; i < 110; i++) {
    let x = rnd(0, 1024), y = rnd(0, 1024), a = rnd(0, 7), w = rnd(3, 9);
    for (let k = 0; k < 16; k++) { g.lineWidth = w *= .9; g.beginPath(); g.moveTo(x, y); a += rnd(-.8, .8); x += Math.cos(a) * 18; y += Math.sin(a) * 18; g.lineTo(x, y); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8; return t;
}
function skins() {
  const shell = pbr('green_metal_rust', 1, { side: THREE.DoubleSide, roughness: 1, metalness: .35 });
  const imgs = new THREE.ImageLoader(manager).setCrossOrigin('anonymous');
  Promise.all(['green_metal_rust', 'rusty_metal_02'].map(id => imgs.loadAsync(`${PH}Textures/jpg/1k/${id}/${id}_diff_1k.jpg`))).then(([a, b]) => { shell.map = crackTexture(a, b); shell.needsUpdate = true; }).catch(() => {});
  const grime = texLoader.load(`${PH}Textures/jpg/1k/concrete_floor_damaged_01/concrete_floor_damaged_01_nor_gl_1k.jpg`);
  grime.wrapS = grime.wrapT = THREE.RepeatWrapping;
  const std = o => new THREE.MeshStandardMaterial(o);
  return {
    shell, metal: pbr('rusty_metal_02', 1, { color: 0x9a9590, side: THREE.DoubleSide }),
    tooth: std({ color: 0x9c8b58, roughness: .38, normalMap: grime }),
    gum: std({ color: 0x3a0b08, roughness: .22, normalMap: grime, side: THREE.DoubleSide }),
    eye: std({ color: 0x0d0c08, roughness: .03, emissive: 0x000000 }),
    pupil: std({ color: 0x000000, emissive: 0xffc070, emissiveIntensity: 2.6 }),
    wire: std({ color: 0x14100e, roughness: .4 }),
  };
}
async function loadBeast() {
  const m = await gltf('models/creature.glb?v=6'), skin = skins();
  m.traverse(o => { if (o.isMesh) { o.material = skin[o.material.name.split('.')[0]] || skin.metal; o.castShadow = o.receiveShadow = true; } });
  const get = n => m.getObjectByName(n) || new THREE.Group();
  const h = get('head'); h.position.set(0, 0, 0); h.scale.setScalar(1.25); head.add(h);
  jaw = h.getObjectByName('jaw') || new THREE.Group();
  merge(jaw); merge(h, [jaw]);
  const n0 = merge(get('neck0')), n1 = merge(get('neck1')); merge(get('hump')); merge(get('flipper'));
  for (let i = 0; i < 15; i++) { const s = (i % 4 === 2 ? n1 : n0).clone(); s.position.set(0, 0, 0); beast.add(s); neck.push(s); }
  for (const [x, z, s, r] of [[1.5, -5.6, 1, .5], [-1.7, -7.2, .8, -.4], [.4, -5.2, .65, 0]]) {
    const u = get('hump').clone(); u.position.set(x, -.35, z); u.scale.setScalar(s); u.rotation.y = r; u.userData.y = -.3; beast.add(u); humps.push(u);
  }
  for (const s of [-1, 1]) { const f = get('flipper').clone(); f.position.set(s * .75, -.16, -3.5); f.scale.set(s * 1.2, 1.2, 1.2); beast.add(f); flippers.push(f); }
}
const P0 = V(), P1 = V(), P2 = V(), P3 = V(), tmpA = V(), tmpB = V(), basis = new THREE.Matrix4();
function bezier(t, out) {
  const u = 1 - t;
  return out.set(0, 0, 0).addScaledVector(P0, u * u * u).addScaledVector(P1, 3 * u * u * t).addScaledVector(P2, 3 * u * t * t).addScaledVector(P3, t * t * t);
}
function poseBeast(t, dt, speed) {
  headPos.lerp(headTarget, 1 - Math.exp(-dt * speed));
  head.position.copy(headPos).add(tmpA.set(Math.sin(t * .7) * .06, Math.sin(t * 1.1) * .05, 0));
  head.lookAt(lookTarget);
  const rise = clamp((headPos.y + 1.6) / 3.4, 0, 1);
  P0.set(0, -1.1, -4.3); P1.set(Math.sin(t * .5) * .25, rise * 1.9 - .5, -4.9);
  P3.set(0, -.02, -.12).applyQuaternion(head.quaternion).add(head.position);
  P2.set(0, -.15, -.9).applyQuaternion(head.quaternion).add(head.position);
  for (let i = 0; i < neck.length; i++) {
    const k = i / (neck.length - 1) * .95, s = neck[i];
    bezier(k, s.position); bezier(k + .02, tmpA).sub(s.position).normalize(); // up = tangent
    tmpB.set(1, 0, 0); const side = tmpB.addScaledVector(tmpA, -tmpA.x).normalize();
    basis.makeBasis(side, tmpA, V().crossVectors(side, tmpA));
    s.quaternion.setFromRotationMatrix(basis);
    s.scale.setScalar(1.75 - k * .7); s.scale.y = 1.35;
  }
  talking = Math.max(0, talking - dt);
  const chatter = talking > 0 ? .12 + Math.abs(Math.sin(t * 11) * Math.sin(t * 3.7)) * .4 : .06 + Math.sin(t * 1.7) * .04;
  if (jaw) jaw.rotation.x = THREE.MathUtils.damp(jaw.rotation.x, Math.max(chatter, jawOpen), 14, dt);
  humps.forEach((u, i) => u.position.y = u.userData.y + Math.sin(t * .8 + i * 2) * .06 - (1 - rise) * .9);
  flippers.forEach((f, i) => { f.position.y = -.2 + Math.sin(t * 1.4 + i * 3) * .1 - (1 - rise) * .7; f.rotation.z = Math.sin(t * 1.4 + i * 3) * .25; });
  waterU.uC.value.set(0, 0, -4.2);
  eyeLight.intensity = .7 + Math.sin(t * 17) * .15 + (Math.random() < .02 ? -1 : 0);
}
const say = (k, secs = 4) => { play('v_' + k, { at: head, vol: 3 }); talking = secs; };

// ---------- props ----------
const interact = []; // {obj, type}
let fridge, door, fridgeLight, doorOpen = 0, basket, screenTex, screenCanvas, screenMesh;
const FOODS = [
  ['Apple', 'food_apple_01', .11], ['Banana', 'bananas', .21, 'bananas_a'], ['Lemon', 'lemon', .095], ['Onion', 'yellow_onion', .11], ['Sweet potato', 'sweet_potato', .15],
  ['Carrot cake', 'carrot_cake', .21], ['Choc cake', 'strawberry_chocolate_cake', .22], ['Croissant', 'croissant', .19], ['Avocado', 'food_avocado_01', .14], ['Burger bun', 'hamburger_buns', .13, 'hamburger_buns_01']
];
const SLOTS = [[-.27, .42], [0, .42], [.27, .42], [-.27, 1.1], [-.22, .76], [.22, .76], [0, 1.1], [.27, 1.1], [-.2, 1.42], [.2, 1.42]];
const BASKET_HOME = V(-.78, .9, -.3);

function fit(obj, size) {
  const box = new THREE.Box3().setFromObject(obj), s = box.getSize(V()), c = box.getCenter(V()), k = size / Math.max(s.x, s.y, s.z);
  obj.position.sub(V(c.x, box.min.y, c.z)); const g = new THREE.Group(); g.add(obj); g.scale.setScalar(k);
  const w = new THREE.Group(); w.add(g); w.userData.h = s.y * k; return w;
}
const shadows = o => o.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
async function place(id, x, y, z, ry = 0, s = 1) { const m = await model(id); m.position.set(x, y, z); m.rotation.y = ry; m.scale.setScalar(s); shadows(m); world.add(m); return m; }

const foods = [];
function spawnFood(i) {
  if (interact.some(o => o.userData.food === i && o.userData.inSlot)) return;
  const f = foods[i].proto.clone(true);
  f.userData = { food: i, h: foods[i].proto.userData.h, inSlot: true };
  const [x, y] = SLOTS[i]; f.position.set(x, y + .008, -.02); fridge.add(f);
  interact.push(f);
}
async function loadFridge() {
  const m = await gltf('models/fridge.glb');
  const paint = pbr('rusty_metal_02', 1.2, { color: 0xffffff }); paint.map = null; paint.metalnessMap = null; paint.color.set(0x9aa596); paint.metalness = .25;
  const std = o => new THREE.MeshStandardMaterial(o);
  const skin = { paint, liner: std({ color: 0xb9bfae, roughness: .45 }), chrome: std({ color: 0xb8bcb4, roughness: .25, metalness: 1 }), glow: std({ color: 0, emissive: 0xdfffee, emissiveIntensity: 3 }) };
  m.traverse(o => { if (o.isMesh) { o.material = skin[o.material.name.split('.')[0]] || paint; o.castShadow = o.receiveShadow = true; } });
  fridge = m.getObjectByName('fridge') || m; fridge.position.set(0, 0, 1.3); fridge.rotation.y = Math.PI; world.add(fridge);
  door = fridge.getObjectByName('door') || new THREE.Group(); merge(fridge, [door]); merge(door); door.traverse(o => o.userData.door = true); interact.push(door);
  fridgeLight = new THREE.PointLight(0xdfffee, 0, 2.2, 1.6); fridgeLight.position.set(0, 1.55, .05); fridge.add(fridgeLight);
}
async function loadFoods() {
  await Promise.all(FOODS.map(async ([name, id, size, node], i) => {
    let m = await model(id);
    if (node && m.getObjectByName(node)) { m = m.getObjectByName(node); m.position.set(0, 0, 0); }
    shadows(m); foods[i] = { name, proto: fit(m, size * 1.3) };
  }));
  FOODS.forEach((_, i) => spawnFood(i));
}
async function loadRoom() {
  place('metal_office_desk', 1.38, 0, .05, -Math.PI / 2, .85);
  const tv = await model('television_02'); tv.scale.setScalar(1.55); tv.position.set(1.22, .672, -.2);
  tv.rotation.y = Math.atan2(-1.22, .25); shadows(tv); world.add(tv); tv.updateMatrixWorld(true);
  // fit the live screen onto the front of the TV
  const box = new THREE.Box3().setFromObject(tv), h = box.max.y - box.min.y;
  const fwd = V(0, 0, 1).applyQuaternion(tv.quaternion), c = V(tv.position.x, box.min.y + h * .54, tv.position.z);
  const hit = new THREE.Raycaster(c.clone().addScaledVector(fwd, 1), fwd.clone().negate()).intersectObject(tv, true)[0];
  screenMesh.position.copy(hit ? hit.point : c.clone().addScaledVector(fwd, .2)).addScaledVector(fwd, .012);
  screenMesh.rotation.y = tv.rotation.y; world.add(screenMesh);
  const glow = new THREE.PointLight(0x66ff99, .5, 1.6, 2); glow.position.copy(screenMesh.position).addScaledVector(fwd, .15); world.add(glow);
  place('Barrel_02', BASKET_HOME.x, 0, BASKET_HOME.z);
  const b = await model('wicker_basket_01'); shadows(b); basket = new THREE.Group(); const bm = fit(b, .46); basket.add(bm);
  basket.userData.basket = true; basket.position.copy(BASKET_HOME); scene.add(basket); interact.push(basket);
  place('Barrel_02', -2.3, 0, .4, 1); place('Barrel_02', -2.75, 0, -.2, 2.5); place('wooden_crate_02', 2.6, 0, 1.6, .4); place('wooden_crate_02', -2.5, 0, 2.2, 1.7);
  place('metal_trash_can', -1.7, 0, 2.6, Math.PI, .9);
  place('modular_industrial_pipes_01', -3.45, 1.45, -3, Math.PI / 2, 1.3); place('modular_industrial_pipes_01', 3.45, 1.45, -5.5, -Math.PI / 2, 1.3);
  place('modular_industrial_pipes_01', 2.7, 1.3, 2.85, Math.PI, 1); place('modular_industrial_pipes_01', -3.45, 1.45, -9, Math.PI / 2, 1.3);
  place('hanging_industrial_lamp', -.3, 3.9, .5); place('industrial_wall_lamp', -3.3, 2, -5, Math.PI / 2, 1.4); place('industrial_wall_lamp', 3.3, 2, -9, -Math.PI / 2, 1.4);
}

// ---------- screen ----------
screenCanvas = document.createElement('canvas'); screenCanvas.width = 512; screenCanvas.height = 400;
screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.anisotropy = 8;
screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(.44, .343), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false, fog: false }));
function drawScreen(title, lines, foot = '', color = '#9dffb0') {
  const g = screenCanvas.getContext('2d');
  g.fillStyle = '#031108'; g.fillRect(0, 0, 512, 400);
  g.fillStyle = color; g.font = 'bold 36px monospace'; g.fillText(title, 24, 52); g.fillRect(24, 68, 464, 3);
  g.font = '34px monospace'; lines.forEach((l, i) => g.fillText(l, 24, 120 + i * 48));
  g.font = '24px monospace'; g.fillText(foot, 24, 378);
  g.fillStyle = '#0005'; for (let y = 0; y < 400; y += 4) g.fillRect(0, y, 512, 2);
  screenTex.needsUpdate = true;
}

// ---------- game ----------
const ROUNDS = 3;
const S = { state: 'menu', t: 0, round: 0, want: [], got: [], idle: 0 };
function showOrder(foot = 'Fridge is behind you.') {
  drawScreen(`IT WANTS  ${S.round}/${ROUNDS}`, S.want.map(i => `${S.got.includes(i) ? '[x]' : '[ ]'} ${FOODS[i][0]}`), S.got.length === S.want.length ? 'Tip the basket into the water!' : foot);
}
function newOrder() {
  S.round++; S.got = [];
  const k = Math.floor(rnd(2, 6)); S.want = [...FOODS.keys()].sort(() => Math.random() - .5).slice(0, k);
  S.state = 'order'; S.idle = 0; showOrder(); play('beep', { at: screenMesh }); say(S.round === 1 ? 'feed' : 'more', S.round === 1 ? 5 : 3);
}
function setState(s) { S.state = s; S.t = 0; }
function resetGame() {
  for (const a of live) { if (a.isPlaying) a.stop(); a.removeFromParent(); } live.clear();
  held.forEach((h, i) => h && (held[i] = null));
  for (const c of [...basket.children].slice(1)) basket.remove(c);
  basket.position.copy(BASKET_HOME); basket.rotation.set(0, 0, 0); scene.add(basket);
  for (const f of falling) f.o.removeFromParent(); falling.length = 0;
  for (let i = interact.length - 1; i >= 0; i--) { const o = interact[i]; if (o.userData.food !== undefined) { o.removeFromParent(); interact.splice(i, 1); } }
  FOODS.forEach((_, i) => spawnFood(i));
  S.round = 0; murk.material.opacity = 0; murk.visible = panel.visible = false; jawOpen = .1;
  headPos.set(0, -2, -3.4); headTarget.copy(headPos); doorOpen = 0; rig.position.set(0, 0, 0);
  startAmbient(); drawScreen('CISTERN 9', ['Night shift.', 'Do not keep it', 'waiting.'], 'Stand by...'); setState('wait');
}
function startAmbient() { play('hum', { vol: .25, loop: true }); play('lap', { vol: .35, loop: true }); play('drain', { at: mouth, vol: .8, loop: true }); }
function jumpscare(why) {
  if (S.state === 'scare' || S.state === 'drown' || S.state === 'dead') return;
  setState('scare'); S.why = why; say('wrong', 2); play('attack', { at: head, vol: 4 }); play('crash', { vol: .9 });
  drawScreen('WRONG', [why], '', '#ff5040');
  held.forEach((h, i) => { if (h) drop(i, true); }); pulse(1, 700);
}
function addToBasket(f) {
  const i = f.userData.food;
  basket.attach(f); const n = basket.children.length - 2;
  f.position.set(((n % 3) - 1) * .11, .035 + Math.floor(n / 3) * .05, (n % 2 - .5) * .09); f.rotation.set(0, rnd(0, 6), 0);
  play('thud', { at: basket, vol: .25, rate: 1.6, dur: .5 });
  interact.splice(interact.indexOf(f), 1);
  setTimeout(() => { if (S.state !== 'dead') spawnFood(i); }, 1200);
  if (S.state !== 'order') return;
  if (!S.want.includes(i) || S.got.includes(i)) return jumpscare(`${FOODS[i][0]}?!`);
  S.got.push(i); play('beep', { at: screenMesh }); showOrder();
}
const falling = [];
function dump() {
  setState('dump'); S.idle = 0;
  for (const f of [...basket.children].slice(1)) { scene.attach(f); falling.push({ o: f, v: V(rnd(-.3, .3), rnd(0, .5), rnd(-1.2, -.5)), wet: false }); }
  drawScreen('FEEDING...', ['Stay back.']); play('growl', { at: head, vol: 3 });
}

// ---------- input ----------
const held = [null, null, null]; // two controllers + mouse
const controllers = [0, 1].map(i => {
  const c = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
  const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(), V(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0x9dffb0, transparent: true, opacity: .35 }));
  ray.scale.z = .6; c.add(ray);
  const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(.028, 2), new THREE.MeshStandardMaterial({ color: 0x1b1e18, roughness: .5, metalness: .6 }));
  grip.add(hand); rig.add(c, grip);
  c.addEventListener('connected', e => c.userData.src = e.data);
  for (const [down, up] of [['squeezestart', 'squeezeend'], ['selectstart', 'selectend']]) {
    c.addEventListener(down, () => { if (!held[i]) press(i); });
    c.addEventListener(up, () => { if (held[i]) drop(i); });
  }
  c.userData.ray = ray; return c;
});
function pulse(v, ms) { for (const c of controllers) c.userData.src?.gamepad?.hapticActuators?.[0]?.pulse(v, ms); }
const caster = new THREE.Raycaster();
function pick(origin, dir) {
  // touching first, then pointing
  let best = null, bd = .17;
  for (const o of interact) {
    if (o.userData.door) continue;
    const d = o.getWorldPosition(tmpA).add(V(0, .05, 0)).distanceTo(origin);
    if (d < bd) { bd = d; best = o; }
  }
  if (best) return best;
  caster.set(origin, dir); caster.far = 3.2;
  const hit = caster.intersectObjects(interact, true)[0];
  if (!hit) return null;
  let o = hit.object; while (o && !interact.includes(o)) o = o.parent;
  return o;
}
function press(i, origin, dir) {
  if (S.state === 'dead') { if (S.t > 1.5) resetGame(); return; }
  if (S.state === 'won') { if (S.t > 3) resetGame(); return; }
  if (S.state === 'scare' || S.state === 'drown') return;
  if (!origin) { const c = controllers[i]; origin = c.getWorldPosition(V()); dir = V(0, 0, -1).applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion())); }
  const o = pick(origin, dir); if (!o) return;
  if (o === door) { doorOpen = doorOpen ? 0 : 1; play(doorOpen ? 'fopen' : 'fclose', { at: door, vol: 1.2, dur: 2 }); return; }
  if (o.userData.food !== undefined && doorOpen === 0) return;
  if (held.includes(o)) return;
  held[i] = o; o.userData.inSlot = false;
  (i < 2 ? controllers[i] : camera).add(o);
  o.rotation.set(0, 0, 0);
  if (o === basket) o.position.set(0, -.14, i < 2 ? -.1 : -.62);
  else o.position.set(0, -(o.userData.h || .1) / 2 - (i < 2 ? 0 : .14), i < 2 ? -.06 : -.45);
  controllers[i]?.userData.src?.gamepad?.hapticActuators?.[0]?.pulse(.5, 60);
}
const worldPos = V();
function nearBasket(o) {
  o.getWorldPosition(worldPos); const b = basket.getWorldPosition(tmpB);
  return Math.hypot(worldPos.x - b.x, worldPos.z - b.z) < .3 && worldPos.y > b.y - .12 && worldPos.y < b.y + .55;
}
function drop(i, silent) {
  const o = held[i]; if (!o) return; held[i] = null;
  if (o === basket) {
    scene.attach(basket); basket.rotation.set(0, 0, 0);
    basket.position.copy(BASKET_HOME); return;
  }
  scene.attach(o);
  if (!silent && !held.includes(basket) && nearBasket(o)) return addToBasket(o);
  if (!silent && held.includes(basket) && nearBasket(o)) return addToBasket(o);
  interact.splice(interact.indexOf(o), 1);
  falling.push({ o, v: V(), wet: false, respawn: o.userData.food });
}

// desktop controls
const keys = {}; let yaw = 0, pitch = -.08, drag = null;
addEventListener('keydown', e => keys[e.code] = true); addEventListener('keyup', e => keys[e.code] = false);
renderer.domElement.addEventListener('pointerdown', e => drag = { x: e.clientX, y: e.clientY, moved: 0 });
addEventListener('pointermove', e => {
  if (!drag || renderer.xr.isPresenting) return;
  yaw -= e.movementX * .004; pitch = clamp(pitch - e.movementY * .004, -1.3, 1.3); drag.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
});
addEventListener('pointerup', e => {
  if (drag && drag.moved < 6 && !renderer.xr.isPresenting && S.state !== 'menu') click(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
  drag = null;
});
function click(nx, ny) {
  caster.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const o = caster.ray.origin.clone(), d = caster.ray.direction.clone();
  if (!held[2]) return press(2, o, d);
  const h = held[2];
  if (h === basket) return drop(2);
  caster.far = 3; if (caster.intersectObject(basket, true).length) { held[2] = null; scene.attach(h); addToBasket(h); } else drop(2);
}

let snapReady = true;
function locomote(dt) {
  let mx = 0, mz = 0;
  if (renderer.xr.isPresenting) {
    for (const c of controllers) {
      const s = c.userData.src; if (!s?.gamepad) continue;
      const [, , x = 0, y = 0] = s.gamepad.axes;
      if (s.handedness === 'left') { if (Math.abs(x) > .15) mx = x; if (Math.abs(y) > .15) mz = y; }
      else if (s.handedness === 'right') {
        if (snapReady && Math.abs(x) > .7) {
          const before = camera.getWorldPosition(V()); rig.rotation.y -= Math.sign(x) * Math.PI / 4; rig.updateMatrixWorld(true);
          rig.position.add(before.sub(camera.getWorldPosition(V()))); snapReady = false;
        } else if (Math.abs(x) < .3) snapReady = true;
      }
    }
  } else {
    camera.rotation.set(pitch, yaw, 0);
    mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
  }
  if ((mx || mz) && S.state !== 'scare' && S.state !== 'drown') {
    const q = camera.getWorldQuaternion(new THREE.Quaternion()), f = V(0, 0, -1).applyQuaternion(q).setY(0).normalize(), r = V(-f.z, 0, f.x);
    const head0 = camera.getWorldPosition(V()), next = head0.clone().addScaledVector(r, mx * dt * 1.2).addScaledVector(f, -mz * dt * 1.2);
    next.x = clamp(next.x, -1.6, .8); next.z = clamp(next.z, -.55, .75);
    rig.position.x += next.x - head0.x; rig.position.z += next.z - head0.z;
  }
}

// drowning overlay + end panel (attached to the head)
const murk = new THREE.Mesh(new THREE.SphereGeometry(.3, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0b1606, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
murk.renderOrder = 10; murk.visible = false; camera.add(murk);
const panelCanvas = document.createElement('canvas'); panelCanvas.width = 1024; panelCanvas.height = 384;
const panelTex = new THREE.CanvasTexture(panelCanvas); panelTex.colorSpace = THREE.SRGBColorSpace;
const panel = new THREE.Mesh(new THREE.PlaneGeometry(.64, .24), new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, depthTest: false, fog: false, toneMapped: false }));
panel.renderOrder = 11; panel.position.set(0, 0, -.7); panel.visible = false; camera.add(panel);
function endPanel(title, sub, color) {
  const g = panelCanvas.getContext('2d'); g.clearRect(0, 0, 1024, 384); g.textAlign = 'center';
  g.fillStyle = color; g.font = 'bold 110px monospace'; g.fillText(title, 512, 160); g.fillStyle = '#dfe8d0'; g.font = '44px monospace'; g.fillText(sub, 512, 280);
  panelTex.needsUpdate = true; panel.visible = true;
}
const bubbles = new THREE.Group(); camera.add(bubbles);
for (let i = 0; i < 40; i++) {
  const b = new THREE.Mesh(new THREE.SphereGeometry(rnd(.002, .008), 8, 6), new THREE.MeshBasicMaterial({ color: 0x8fae8a, transparent: true, opacity: .5, depthTest: false }));
  b.renderOrder = 11; b.position.set(rnd(-.2, .2), rnd(-.2, .2), rnd(-.28, -.15)); bubbles.add(b);
}
bubbles.visible = false;

function update(dt, t) {
  S.t += dt; waterU.uT.value = t; locomote(dt);
  const eye = camera.getWorldPosition(V());
  let speed = 2.2; jawOpen = .08; lookTarget.copy(eye);
  switch (S.state) {
    case 'wait': if (S.t > 3) { setState('emerge'); play('bubbles', { at: water, vol: 2 }); play('splash', { at: head, vol: 1.5, dur: 4 }); } break;
    case 'emerge': headTarget.set(0, 1.85, -2.5); speed = 1.1; waterU.uA.value = Math.max(0, 1 - S.t / 4);
      if (S.t > 3 && !S.spoke) { S.spoke = true; say('intro', 4); play('tense', { at: head, vol: 2 }); }
      if (S.t > 7) { S.spoke = false; newOrder(); S.t = 0; } break;
    case 'order': headTarget.set(Math.sin(t * .23) * .5, 1.8 + Math.sin(t * .41) * .15, -2.45);
      S.idle += dt; if (S.idle > 28) { S.idle = 0; say('wait', 4); }
      if (held.includes(basket) && S.got.length === S.want.length && basket.getWorldPosition(worldPos).z < -.6) { const i = held.indexOf(basket); dump(); setTimeout(() => { if (held[i] === basket) drop(i); }, 500); }
      break;
    case 'dump': headTarget.set(0, S.t < 1.2 ? 1.4 : -.1, -2.1); lookTarget.set(0, -.2, -1.6); speed = 3; jawOpen = .85; waterU.uA.value = .4;
      if (S.t > 1.6 && !S.ate) { S.ate = true; play('chew', { at: head, vol: 3, dur: 2.5 }); play('bone', { at: head, vol: 2, dur: 2 }); }
      if (S.t > 2.4) { jawOpen = Math.abs(Math.sin(t * 9)) * .5; for (const f of falling) f.o.removeFromParent(); falling.length = 0; }
      if (S.t > 4.2) { setState('sink'); S.ate = false; say(S.round >= ROUNDS ? 'end' : 'yum', 3); } break;
    case 'sink': headTarget.set(0, S.t < 2.5 ? 1.7 : -2.2, -3.2); speed = 1.6;
      if (S.t > 2.5 && S.t - dt <= 2.5) { play('bubbles', { at: water, vol: 2 }); }
      waterU.uA.value = S.t > 2.5 ? Math.max(0, 1 - (S.t - 2.5) / 3) : 0;
      if (S.t > 6) {
        if (S.round >= ROUNDS) { setState('won'); drawScreen('SHIFT OVER', ['It is full.', 'You live.'], 'Grab to play again'); endPanel('SURVIVED', 'Press trigger to play again', '#9dffb0'); }
        else { setState('emerge'); S.t = 2.9; S.spoke = true; play('bubbles', { at: water, vol: 2 }); }
      } break;
    case 'won': headTarget.set(0, -2.5, -3.6); break;
    case 'scare': {
      const f = V(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
      headTarget.copy(eye).addScaledVector(f, S.t < .9 ? 1.6 : 1.4).add(V(Math.sin(t * 53) * .05, -.28 + Math.sin(t * 61) * .04, 0));
      speed = 11; jawOpen = .95;
      if (S.t > 1.7) { setState('drown'); play('under', { vol: 1.5 }); play('bubbles', { vol: 2 }); play('splash', { vol: 1.5, dur: 3 }); murk.visible = bubbles.visible = true; pulse(.6, 1500); }
    } break;
    case 'drown': headTarget.set(eye.x, -.5, eye.z - 1.2); speed = 1.5; jawOpen = .7;
      murk.material.opacity = clamp(S.t / 3.5, 0, 1); murk.material.color.setHSL(.27, .5, .08 * (1 - clamp((S.t - 1) / 3, 0, .95)));
      if (S.t > 4) { setState('dead'); bubbles.visible = false; headPos.set(0, -2.5, -3.6); endPanel('YOU DROWNED', `${S.why}  -  trigger to retry`, '#ff5040'); for (const a of live) if (a.isPlaying) a.stop(); }
      break;
    case 'dead': headTarget.set(0, -2.5, -3.6); break;
  }
  if (bubbles.visible) for (const b of bubbles.children) { b.position.y += dt * (.1 + b.geometry.parameters.radius * 25); if (b.position.y > .2) b.position.y = -.2; }
  poseBeast(t, dt, speed);
  for (let i = falling.length - 1; i >= 0; i--) {
    const f = falling[i]; f.v.y -= 6 * dt; f.o.position.addScaledVector(f.v, dt); f.o.rotation.x += dt * 3;
    const ground = f.o.position.z > -.75 ? 0 : -.22;
    if (f.o.position.y < ground) {
      if (ground < 0 && !f.wet) { f.wet = true; play('splash', { at: f.o, vol: .5, rate: 1.5, dur: 1 }); f.v.set(0, -.15, 0); }
      if (ground === 0) f.o.position.y = 0;
      if (f.respawn !== undefined) { const k = f.respawn; f.o.removeFromParent(); falling.splice(i, 1); spawnFood(k); }
      else if (f.o.position.y < -.5) { f.o.removeFromParent(); falling.splice(i, 1); }
    }
  }
  if (door) { door.rotation.y = THREE.MathUtils.damp(door.rotation.y, -doorOpen * 1.95, 6, dt); fridgeLight.intensity = doorOpen * 1.4; }
  const d = dust.geometry.attributes.position;
  for (let i = 0; i < d.count; i++) d.setY(i, (d.getY(i) + dt * .02 * (1 + i % 3)) % 3.2); d.needsUpdate = true;
  const r = drips.geometry.attributes.position;
  for (let i = 0; i < r.count; i++) { let y = r.getY(i) - dt * (2 + i % 4); if (y < -.2) y = rnd(2.5, 3.3); r.setY(i, y); } r.needsUpdate = true;
  lamps[0].l.intensity = lamps[0].power * (Math.random() < .012 ? .25 : 1) * (S.state === 'scare' ? (Math.sin(t * 40) > 0 ? 1 : .05) : 1);
}

// ---------- boot ----------
const clock = new THREE.Clock(); let time = 0;
function frame() { const dt = Math.min(clock.getDelta(), .05); time += dt; if (S.state !== 'menu') update(dt, time); else { waterU.uT.value += dt; } renderer.render(scene, camera); }
function bakeEnvironment() {
  // reflections come from the room itself, captured once from above the pool
  const pm = new THREE.PMREMGenerator(renderer);
  world.position.set(0, -1, 2.5);
  const panels = new THREE.Group();
  for (const [x, y, z, c, s] of [[0, 2.6, -2, 0xbfe8b0, 1.2], [-2.5, 1, -3, 0xffa255, .6], [2.5, 1, -5, 0x7fd0b0, .6], [0, 2, 2, 0xffc080, .5]]) {
    const q = new THREE.Mesh(new THREE.SphereGeometry(s * .35, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(6), fog: false })); q.position.set(x, y, z); panels.add(q);
  }
  scene.add(panels); beast.visible = false;
  const env = pm.fromScene(scene, 0, .1, 40).texture;
  world.position.set(0, 0, 0); scene.remove(panels); beast.visible = true;
  scene.environment = env; scene.environmentIntensity = .75; pm.dispose();
}
async function boot() {
  drawScreen('CISTERN 9', ['Night shift.'], 'Stand by...');
  await Promise.all([loadBeast(), loadFridge().then(loadFoods).catch(e => console.error(e)), loadRoom()]);
  await new Promise(r => { const done = () => r(); if (manager.itemsLoaded >= manager.itemsTotal) done(); else manager.onLoad = done; });
  bakeEnvironment();
  renderer.setAnimationLoop(frame);
  $('load').textContent = 'Ready';
  $('flat').disabled = false;
  const ok = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  $('vr').disabled = !ok; if (!ok) $('vr').textContent = 'VR not available here';
  const begin = () => { $('ui').style.display = 'none'; listener.context.resume(); if (S.state === 'menu') resetGame(); };
  $('flat').onclick = begin;
  $('vr').onclick = async () => {
    listener.context.resume();
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
    await renderer.xr.setSession(session); begin();
    session.addEventListener('end', () => { camera.position.set(0, 1.6, 0); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); $('ui').style.display = ''; });
  };
  window.game = { merge, S, THREE, scene, camera, renderer, interact, basket, press, drop, click, addToBasket, jumpscare, begin, setView: (y, p) => { yaw = y; pitch = p; }, step: (n, dt = .05) => { for (let i = 0; i < n; i++) { time += dt; update(dt, time); } renderer.render(scene, camera); }, openFridge: () => doorOpen = 1 };
}
boot();
