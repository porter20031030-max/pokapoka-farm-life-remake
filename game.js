import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createFarmingSystem } from './farming-system.js';
import { createCookingSystem } from './cooking-system.js';
import { createAnimalSystem } from './animal-system.js';
import { createProcessingWorkshop } from './processing-workshop.js';
import { createGameDayCoordinator } from './game-day-coordinator.js';

const statusEl = document.getElementById('status');
const infoEl = document.getElementById('info');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
document.getElementById('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfe3f2);
scene.fog = new THREE.Fog(0xbfe3f2, 70, 160);
const camera = new THREE.PerspectiveCamera(46, 1, .5, 300);
let azimuth = .5, polar = 1.05, distance = 42;
const camTarget = new THREE.Vector3(0, 1, 0);
function applyCamera() {
  camera.position.set(camTarget.x + distance * Math.sin(polar) * Math.sin(azimuth),
    camTarget.y + distance * Math.cos(polar),
    camTarget.z + distance * Math.sin(polar) * Math.cos(azimuth));
  camera.lookAt(camTarget);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize(); applyCamera();
scene.add(new THREE.HemisphereLight(0xffffff, 0x8fbf7a, 1.1));
const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
sun.position.set(18, 30, 12); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
scene.add(sun);
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .9, ...o });
function box(w, h, d, c, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m;
}
function ball(r, c, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat(c));
  m.position.set(x, y, z); m.castShadow = true; return m;
}
function label(text, x, y, z) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,246,227,.92)';
  g.beginPath(); g.roundRect(56, 24, 400, 80, 40); g.fill();
  g.fillStyle = '#4a2c16'; g.font = '700 44px sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
  s.scale.set(5, 1.25, 1); s.position.set(x, y, z); scene.add(s); return s;
}
// 島（軽量）
const island = new THREE.Group(); scene.add(island);
const top = new THREE.Mesh(new THREE.CylinderGeometry(24, 20, 2.4, 48), mat(0x8fce72));
top.position.y = -1.2; top.receiveShadow = true; island.add(top);
const cliff = new THREE.Mesh(new THREE.CylinderGeometry(20, 7, 9, 48), mat(0x9a7a5c, { flatShading: true }));
cliff.position.y = -6.8; island.add(cliff);
const sea = new THREE.Mesh(new THREE.CircleGeometry(90, 48), mat(0x5db8d8, { roughness: .35 }));
sea.rotation.x = -Math.PI / 2; sea.position.y = -2.6; scene.add(sea);
// 土の道
function path(w, d, x, z) {
  const m = box(w, .06, d, 0xb98d5f, x, .03, z); m.castShadow = false; island.add(m);
}
path(1.7, 30, 0, 2); path(34, 1.7, 0, 3.2); path(34, 1.7, 0, -9.8);
path(1.7, 21, -9.5, 1); path(1.7, 21, 9.5, 1);
// 家（Claude制作 house.glb）
const house = new THREE.Group(); house.position.set(0, 0, -14); island.add(house);
label('自宅', 0, 7.2, -14);
// 温室
const gh = new THREE.Group(); gh.position.set(16, 0, -13.8); island.add(gh);
const glass = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 5.4),
  new THREE.MeshStandardMaterial({ color: 0xbfe8ff, transparent: true, opacity: .38, roughness: .15 }));
glass.position.y = 1.6; gh.add(glass);
gh.add(box(7.4, .3, 5.8, 0x7fae8a, 0, 3.35, 0));
for (let i = 0; i < 4; i++) gh.add(box(1.4, .35, 2.2, 0x6b4a2f, -2.4 + i * 1.6, .2, 0));
label('魔法作物温室', 16, 5.2, -13.8);
// 予定地・施設
function reserved(text, x, z, w, d) {
  const m = box(w, .08, d, 0xd8c49a, x, .04, z); m.castShadow = false; island.add(m);
  label(text, x, 2.2, z);
}
reserved('牛小屋 予定地', -16, -5.4, 9.4, 5.4);
reserved('羊小屋 予定地', -16, 4.6, 9.4, 5.6);
reserved('鶏小屋 予定地', 20.6, -5, 6.2, 9.6);
// 水田
const paddy = box(5.2, .18, 7.6, 0x7fc8e8, 13, .09, -5); island.add(paddy);
label('水田', 13, 2.2, -9.6);
// クラフト作業場
const craft = new THREE.Group(); craft.position.set(14.2, 0, 5.2); island.add(craft);
for (const [x, z] of [[-2.6, -1.8], [2.6, -1.8], [-2.6, 1.8], [2.6, 1.8]])
  craft.add(box(.28, 2.8, .28, 0x8a6248, x, 1.4, z));
const croof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 1.8, 4), mat(0xa86a44, { flatShading: true }));
croof.position.y = 3.7; croof.rotation.y = Math.PI / 4; croof.castShadow = true; craft.add(croof);
craft.add(box(2.6, .9, 1.2, 0xb9793f, 0, .45, 0));
label('クラフト作業場', 14.2, 5.6, 5.2);
// 井戸・箱・木
const well = new THREE.Group(); well.position.set(3.1, 0, 7.4); island.add(well);
const ring = new THREE.Mesh(new THREE.CylinderGeometry(.85, .95, .8, 16, 1, true), mat(0x9c9385));
ring.position.y = .4; well.add(ring);
well.add(box(.16, 1.7, .16, 0x8a6248, -.8, .85, 0)); well.add(box(.16, 1.7, .16, 0x8a6248, .8, .85, 0));
well.add(box(2, .16, 1.2, 0xd95f43, 0, 1.8, 0));
island.add(box(1.2, 1, 1.2, 0xb9793f, 6.4, .5, 7.4)); label('出荷箱', 6.4, 2.2, 7.4);
island.add(box(1.2, 1.2, 1.2, 0x7fae8a, -4.8, .6, 8)); label('種の注文箱', -4.8, 2.4, 8);
for (const [x, z] of [[-21, -13], [-21, 12], [21, 12], [8, -17], [-8, -17], [22, -14]]) {
  const t = new THREE.Group(); t.position.set(x, 0, z);
  t.add(box(.45, 2.2, .45, 0x8a6248, 0, 1.1, 0));
  t.add(ball(1.7, 0x5da85e, 0, 3.1, 0)); t.add(ball(1.2, 0x7fbf6a, .9, 2.5, .3));
  island.add(t);
}
// 畑12区画
const plots = [];
for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
  const x = -4.65 + i * 3.1, z = -6.9 + j * 3.1;
  const soil = box(2.7, .22, 2.7, 0x8a6844, x, .11, z); island.add(soil);
  const crop = new THREE.Group(); crop.position.set(x, .22, z); island.add(crop);
  plots.push({ id: `plot_${j * 4 + i + 1}`, x, z, soil, crop, key: '' });
}
label('畑 12区画', 0, 2.6, -9.9);
// システム接続（前に送ってもらったモジュール）
const FARM_KEY = 'pokapoka-farm3d-v1';
let farm;
try {
  const saved = JSON.parse(localStorage.getItem(FARM_KEY) || 'null');
  farm = saved ? createFarmingSystem({ state: saved }) : null;
} catch { farm = null; }
if (!farm) {
  farm = createFarmingSystem({ season: 'autumn', money: 500 });
  farm.addSeeds('sweet_potato', 12); farm.addSeeds('eggplant', 6);
  for (let i = 0; i < 6; i++) {
    farm.till(`plot_${i + 1}`);
    farm.plant(`plot_${i + 1}`, i % 2 ? 'eggplant' : 'sweet_potato');
  }
}
const cooking = createCookingSystem({});
try { const s = JSON.parse(localStorage.getItem('pokapoka-cooking-v1') || 'null'); if (s) cooking.loadState(s); } catch {}
const animals = createAnimalSystem();
try { const s = JSON.parse(localStorage.getItem('pokapoka-animals-v1') || 'null'); if (s) animals.loadState(s); } catch {}
const workshop = createProcessingWorkshop(); workshop.setWorkshopBuilt(true);
try { const s = JSON.parse(localStorage.getItem('pokapoka-workshop-v1') || 'null'); if (s) workshop.loadState(s); } catch {}
const coordinator = createGameDayCoordinator({ farm, animals, workshop });
const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
function saveAll() {
  try {
    localStorage.setItem(FARM_KEY, JSON.stringify(farm.getState()));
    localStorage.setItem('pokapoka-cooking-v1', JSON.stringify(cooking.getStateForSave()));
    localStorage.setItem('pokapoka-animals-v1', JSON.stringify(animals.getStateForSave()));
    localStorage.setItem('pokapoka-workshop-v1', JSON.stringify(workshop.getStateForSave()));
  } catch {}
}
function refreshInfo() {
  const o = farm.getFarmOverview();
  infoEl.textContent = `${SEASONS[o.season]} ${o.day}日目　体力 ${o.stamina}　${o.money}G`;
}
const CROP_COLORS = { sweet_potato: 0xb06a9a, eggplant: 0x6b4a9a, tomato: 0xe86a4a, corn: 0xf2c94c,
  cucumber: 0x5da85e, turnip: 0xfdf8ee, cabbage: 0xb5dc9a, spinach: 0x5da85e, rice: 0xf2d98a };
function refreshPlots() {
  for (const p of plots) {
    const v = farm.getPlotVisualState(p.id);
    p.soil.material.color.set(v.watered ? 0x5a3d24 : v.stage === 'empty_soil' ? 0xa67c52 : 0x8a6844);
    const key = `${v.cropId || ''}:${v.stage}`;
    if (key === p.key) continue;
    p.key = key; p.crop.clear();
    if (!v.cropId) continue;
    const scale = { seedling: .45, growing: .75, nearly_mature: 1, mature: 1.15 }[v.stage] || .6;
    for (const [dx, dz] of [[-.7, -.7], [.7, -.7], [0, 0], [-.7, .7], [.7, .7]]) {
      const g = new THREE.Group(); g.position.set(dx, 0, dz); g.scale.setScalar(scale);
      for (let i = 0; i < 5; i++) {
        const leaf = ball(.28, 0x5da85e, Math.cos(i * 1.26) * .28, .3, Math.sin(i * 1.26) * .28);
        leaf.scale.y = .55; g.add(leaf);
      }
      if (v.stage === 'nearly_mature' || v.stage === 'mature')
        g.add(ball(.24, CROP_COLORS[v.cropId] || 0xe86a4a, 0, .55, 0));
      p.crop.add(g);
    }
  }
  refreshInfo();
}
// 主人公 witch-doll 軽量版
const hero = new THREE.Group(); hero.position.set(0, 0, 10.5); scene.add(hero);
let mixer = null; const actions = {}; let current = null;
function play(name, once = false) {
  const a = actions[name]; if (!a) return;
  for (const x of Object.values(actions)) if (x !== a) x.stop();
  a.reset(); a.enabled = true; a.setEffectiveWeight(1);
  a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
  a.clampWhenFinished = once; a.play(); current = name;
}
async function loadPacked(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  const bin = atob((await res.text()).replace(/\s+/g, ''));
  const gz = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new GLTFLoader().parseAsync(await new Response(stream).arrayBuffer(), '');
}
loadPacked('./assets/house.glb.gz.b64').then(gltf => {
  const m = gltf.scene;
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m);
  const sz = new THREE.Vector3(); b.getSize(sz);
  const sc = sz.y > 0 ? 5.2 / sz.y : 1;
  m.scale.setScalar(sc);
  m.position.set(-(b.min.x + b.max.x) / 2 * sc, -b.min.y * sc, -(b.min.z + b.max.z) / 2 * sc);
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  house.add(m);
}).catch(() => {});
loadPacked('./assets/farm-buildings.glb.gz.b64').then(gltf => {
  const m = gltf.scene;
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m);
  const sz = new THREE.Vector3(); b.getSize(sz);
  const sc = sz.x > 0 ? 34 / sz.x : 1;
  m.scale.setScalar(sc);
  m.position.set(-(b.min.x + b.max.x) / 2 * sc, -b.min.y * sc, -2 - (b.min.z + b.max.z) / 2 * sc);
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  island.add(m);
}).catch(() => {});
loadPacked('./assets/witch-doll-light.glb.gz.b64').then(gltf => {
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3(); bbox.getSize(size);
  const s = size.y > 0 ? 1.65 / size.y : 1;
  model.scale.setScalar(s); model.position.y = -bbox.min.y * s;
  model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  hero.add(model);
  mixer = new THREE.AnimationMixer(model);
  for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  mixer.addEventListener('finished', () => play('Idle'));
  play('Idle');
  statusEl.textContent = '地面か畑をタップしてね';
}).catch(() => { statusEl.textContent = '主人公を読み込めなかったよ'; });
// 移動
let target = null, pendingPlot = null, heroState = 'idle', actionT = 0;
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  if (mixer) mixer.update(dt);
  if (target) {
    const d = target.clone().sub(hero.position); d.y = 0;
    const dist = d.length(), speed = dist > 7 ? 3.3 : 1.7;
    if (dist < .15) {
      target = null;
      if (pendingPlot) { const p = pendingPlot; pendingPlot = null; doPlot(p); }
      else { play('Idle'); statusEl.textContent = '地面か畑をタップしてね'; }
    } else {
      d.normalize();
      hero.position.addScaledVector(d, Math.min(dist, speed * dt));
      hero.rotation.y = Math.atan2(d.x, d.z);
      if (current !== 'Walk') play('Walk');
    }
  }
  if (heroState === 'magic') {
    actionT += dt;
    hero.position.y = Math.sin(Math.min(actionT / 3, 1) * Math.PI) * .45;
    if (actionT >= 3) { heroState = 'idle'; hero.position.y = 0; play('Idle'); }
  }
  renderer.render(scene, camera);
}
animate();
function doPlot(p) {
  hero.rotation.y = Math.atan2(p.x - hero.position.x, p.z - hero.position.z);
  const s = farm.getPlotSummary(p.id);
  try {
    if (s.harvestReady) { farm.harvest(p.id); play('Bow', true); statusEl.textContent = '収穫できたよ！🧺'; }
    else if (s.cropId) { farm.water(p.id); play('Magic', true); statusEl.textContent = '水やりしたよ💧'; }
    else if (s.tilled) {
      const seeds = farm.getSeedInventory().filter(x => x.amount > 0);
      if (!seeds.length) { statusEl.textContent = '種がないよ。種注文してね'; return; }
      farm.plant(p.id, seeds[0].cropId); play('Bow', true); statusEl.textContent = '種をまいたよ🌱';
    } else { farm.till(p.id); play('Bow', true); statusEl.textContent = '耕したよ。もう一度タップで種まき'; }
  } catch (e) { statusEl.textContent = e.message || 'できなかったよ'; }
  saveAll(); refreshPlots();
}
// タップ・ドラッグ
const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
let down = null, dragged = false;
renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; dragged = false; });
renderer.domElement.addEventListener('pointermove', e => {
  if (!down) return;
  const dx = e.clientX - down[0], dy = e.clientY - down[1];
  if (Math.abs(dx) + Math.abs(dy) > 8) dragged = true;
  if (dragged) { azimuth -= dx * .005; polar = THREE.MathUtils.clamp(polar - dy * .003, .35, 1.45); applyCamera(); down = [e.clientX, e.clientY]; }
});
renderer.domElement.addEventListener('pointerup', e => {
  const wasDrag = dragged; down = null; dragged = false;
  if (wasDrag) return;
  pointer.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(ground, hit)) return;
  hit.x = THREE.MathUtils.clamp(hit.x, -22, 22);
  hit.z = THREE.MathUtils.clamp(hit.z, -17, 17);
  const p = plots.find(q => Math.abs(q.x - hit.x) < 1.5 && Math.abs(q.z - hit.z) < 1.5);
  if (p) {
    pendingPlot = p;
    target = new THREE.Vector3(p.x, 0, p.z + 2.3);
    statusEl.textContent = '畑へ行くよ';
  } else {
    pendingPlot = null; target = hit;
    statusEl.textContent = hit.distanceTo(hero.position) > 7 ? '走って行くよ' : '歩いて行くよ';
  }
});
renderer.domElement.addEventListener('wheel', e => {
  distance = THREE.MathUtils.clamp(distance + e.deltaY * .03, 14, 80); applyCamera();
}, { passive: true });
// ボタン
document.querySelectorAll('#actions button').forEach(b => b.addEventListener('click', () => {
  const a = b.dataset.a;
  if (a === 'wave') { play('Wave', true); statusEl.textContent = '挨拶しているよ👋'; }
  else if (a === 'bow') { play('Bow', true); statusEl.textContent = 'お礼しているよ🙇'; }
  else if (a === 'sit') {
    if (current === 'Sit') { play('Idle'); statusEl.textContent = '立ったよ'; }
    else { play('Sit'); statusEl.textContent = '座っているよ（もう一度で立つ）'; }
  }
  else if (a === 'magic') {
    heroState = 'magic'; actionT = 0; play('Magic', true);
    let n = 0;
    try { n = farm.waterWithMagic(hero.position.x, hero.position.z, 7)?.watered?.length || 0; } catch {}
    statusEl.textContent = n ? `水やり魔法！${n}区画に水が降ったよ✨` : '魔法を使っているよ✨';
    saveAll(); refreshPlots();
  }
  else if (a === 'water' || a === 'harvest') {
    const p = plots.reduce((best, q) =>
      q.crop.position.distanceTo(hero.position) < best.crop.position.distanceTo(hero.position) ? q : best, plots[0]);
    pendingPlot = p; target = new THREE.Vector3(p.x, 0, p.z + 2.3);
    statusEl.textContent = '畑へ行くよ';
  }
  else if (a === 'next') {
    const o = farm.getFarmOverview();
    const nextSeason = o.day % 28 === 0
      ? { spring: 'summer', summer: 'autumn', autumn: 'winter', winter: 'spring' }[o.season] : undefined;
    try { coordinator.advanceDay(nextSeason); }
    catch { farm.advanceDay(nextSeason); animals.advanceDay(1); workshop.advanceDay(1); }
    try {
      const products = animals.getProductInventory();
      const req = Object.entries(products).filter(([, v]) => v > 0)
        .map(([itemId, amount]) => ({ itemId, amount }));
      if (req.length) animals.transferProductsToCooking(cooking, req);
    } catch {}
    const o2 = farm.getFarmOverview();
    statusEl.textContent = `朝になったよ（${SEASONS[o2.season]} ${o2.day}日目）`;
    saveAll(); refreshPlots();
  }
  else if (a === 'ship') {
    try {
      const r = farm.ship();
      statusEl.textContent = r.total ? `出荷したよ📦 ${r.total}G` : '出荷できる作物がないよ';
    } catch (e) { statusEl.textContent = e.message; }
    saveAll(); refreshPlots();
  }
  else if (a === 'seed') {
    const bought = [];
    for (const item of farm.getSeedOrderCatalog()) {
      const n = Math.min(3, item.maxAffordable || 0);
      if (n > 0) { farm.buySeeds(item.id, n); bought.push(`${item.name}×${n}`); }
    }
    statusEl.textContent = bought.length ? `種を注文したよ🌱 ${bought.join('、')}` : '買える種がないよ';
    saveAll(); refreshPlots();
  }
  else if (a === 'cook') {
    let done = null;
    for (const r of cooking.getRecipeCatalog()) {
      try { cooking.craft(r.id, farm); done = r.name; break; } catch {}
    }
    statusEl.textContent = done ? `${done}を作ったよ🍳` : '材料が足りないよ';
    saveAll(); refreshPlots();
  }
}));
// 持ち物・立ち絵
const bagEl = document.getElementById('bag');
document.getElementById('bagBtn').addEventListener('click', () => {
  const seeds = farm.getSeedInventory().filter(s => s.amount > 0)
    .map(s => `<p>🌱 ${s.name}の種 ×${s.amount}</p>`).join('') || '<p>まだないよ</p>';
  const produce = farm.getProduceInventory()
    .map(p => `<p>🧺 ${p.name || p.cropId} ×${p.amount ?? p.total ?? 0}</p>`).join('') || '<p>まだないよ</p>';
  document.getElementById('bagPanel').innerHTML =
    `<h2>🎒 持ち物</h2><h3>種</h3>${seeds}<h3>収穫物</h3>${produce}<p>タップで閉じる</p>`;
  bagEl.classList.add('open');
});
bagEl.addEventListener('click', () => bagEl.classList.remove('open'));
const portraitEl = document.getElementById('portrait');
let portraitLoaded = false;
document.getElementById('portraitBtn').addEventListener('click', async () => {
  portraitEl.classList.add('open');
  if (portraitLoaded) return;
  try {
    const res = await fetch('./assets/witch-doll-portrait.webp.b64');
    const bin = atob((await res.text()).replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    document.getElementById('portraitImg').src =
      URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
    portraitLoaded = true;
  } catch { portraitEl.classList.remove('open'); }
});
portraitEl.addEventListener('click', () => portraitEl.classList.remove('open'));
refreshPlots();
