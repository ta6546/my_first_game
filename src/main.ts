import * as THREE from 'three';
import { Controls, MODES } from './controls';
import { playerSprite, zombieSprite } from './textures';
import { billboard, buildWorld, MAP_HALF, pushOut } from './world';

// ───────────── 기본 설정 ─────────────
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// 강한 빛을 받아도 색이 하얗게 날아가지 않도록 영화식 톤 매핑을 쓴다.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.5;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const NIGHT = new THREE.Color('#0b0f18');
scene.background = NIGHT;
scene.fog = new THREE.Fog(NIGHT, 16, 38);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const controls = new Controls(renderer.domElement);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ───────────── 조명: 달빛 + 손전등 + 주변 등불 ─────────────
scene.add(new THREE.HemisphereLight('#4a5a88', '#141a10', 1.1));
const moon = new THREE.DirectionalLight('#8ea4d8', 0.7);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 100 });
scene.add(moon, moon.target);

const flashlight = new THREE.SpotLight('#ffe2a8', 30, 22, 0.45, 0.45, 1.2);
flashlight.castShadow = true;
flashlight.shadow.mapSize.set(1024, 1024);
flashlight.shadow.camera.near = 0.3;
scene.add(flashlight, flashlight.target);

const lantern = new THREE.PointLight('#ffcf8a', 4, 7, 1.5);
scene.add(lantern);

// ───────────── 세계 ─────────────
const world = buildWorld(scene);

function blobShadow() {
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(0.38, 16),
    new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  scene.add(m);
  return m;
}

// ───────────── 플레이어 ─────────────
const player = {
  pos: new THREE.Vector3(0, 0, 3),
  facing: new THREE.Vector3(0, 0, -1),
  mesh: billboard(playerSprite(), 1.75),
  shadow: blobShadow(),
  hp: 100,
  cooldown: 0,
  kills: 0,
  items: 0,
  dead: false,
};
// 플레이어는 조명 영향을 받지 않게 해서 (손전등에 얼굴이 타지 않고) 어둠 속에서도 항상 보이게 한다.
{
  const lit = player.mesh.material as THREE.MeshLambertMaterial;
  player.mesh.material = new THREE.MeshBasicMaterial({ map: lit.map, alphaTest: 0.5, side: THREE.DoubleSide, color: '#b4b8c4' });
}
scene.add(player.mesh);
world.billboards.push(player.mesh);

// ───────────── 좀비 ─────────────
interface Zombie {
  pos: THREE.Vector3;
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  shadow: THREE.Mesh;
  hp: number;
  chase: number; // 남은 추적 시간 (0이면 배회)
  wander: THREE.Vector3;
  wanderTime: number;
  knock: THREE.Vector3;
  flash: number;
  dead: number; // 0 = 살아 있음, 그 외 = 죽은 뒤 지난 시간
}
const zombieArt = zombieSprite();
const zombies: Zombie[] = [];
const ZOMBIE_COUNT = 16;

function freeSpot(minDistFromPlayer: number) {
  const p = new THREE.Vector3();
  for (let i = 0; i < 200; i++) {
    p.set((Math.random() * 2 - 1) * (MAP_HALF - 3), 0, (Math.random() * 2 - 1) * (MAP_HALF - 3));
    if (p.distanceTo(player.pos) < minDistFromPlayer) continue;
    const q = p.clone();
    pushOut(q, 0.6, world.obstacles);
    if (q.distanceTo(p) < 0.01) return p;
  }
  return p;
}

function spawnZombie(z?: Zombie) {
  const pos = freeSpot(16);
  if (!z) {
    const mesh = billboard(zombieArt, 1.7);
    const mat = (mesh.material as THREE.MeshLambertMaterial).clone();
    mat.transparent = true;
    mesh.material = mat;
    scene.add(mesh);
    world.billboards.push(mesh);
    z = { pos, mesh, mat, shadow: blobShadow(), hp: 3, chase: 0, wander: pos.clone(), wanderTime: 0, knock: new THREE.Vector3(), flash: 0, dead: 0 };
    zombies.push(z);
  }
  Object.assign(z, { pos, hp: 3, chase: 0, wanderTime: 0, dead: 0, flash: 0 });
  z.wander.copy(pos);
  z.knock.set(0, 0, 0);
  z.mat.opacity = 1;
  z.mesh.visible = z.shadow.visible = true;
}
for (let i = 0; i < ZOMBIE_COUNT; i++) spawnZombie();

// ───────────── 효과: 휘두르기 궤적, 소음 파동 ─────────────
const swingFx = new THREE.Mesh(
  new THREE.RingGeometry(0.5, 1.9, 16, 1, -0.9, 1.8).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: '#f0d080', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
);
swingFx.position.y = 0.05;
scene.add(swingFx);

const noiseFx = new THREE.Mesh(
  new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: '#d9a440', transparent: true, opacity: 0, depthWrite: false }),
);
noiseFx.position.y = 0.05;
scene.add(noiseFx);
let noiseT = 1, noiseR = 1;

/** 소리를 내면 반경 안의 좀비가 몰려온다 */
function makeNoise(radius: number) {
  noiseT = 0;
  noiseR = radius;
  noiseFx.position.set(player.pos.x, 0.05, player.pos.z);
  for (const z of zombies) if (!z.dead && z.pos.distanceTo(player.pos) < radius) z.chase = 6;
}

// ───────────── HUD ─────────────
const $ = (id: string) => document.getElementById(id)!;
const logEl = $('log');
function log(text: string) {
  const d = document.createElement('div');
  d.textContent = text;
  logEl.appendChild(d);
  while (logEl.children.length > 5) logEl.firstElementChild!.remove();
  setTimeout(() => (d.style.opacity = '0'), 3500);
  setTimeout(() => d.remove(), 4200);
}

const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('#modes button')];
modeButtons.forEach((b) => b.addEventListener('click', () => controls.setMode(Number(b.dataset.mode))));
controls.onModeChange = (m) => {
  modeButtons.forEach((b, i) => b.classList.toggle('on', i === m));
  $('modeDesc').innerHTML = MODES[m].desc;
  $('edgeL').style.display = $('edgeR').style.display = m === 1 ? 'block' : 'none';
  $('cross').style.display = m === 2 ? 'block' : 'none';
  log(`조작 방식: ${MODES[m].name}`);
};
controls.setMode(0);

let running = false;
const overlay = $('overlay');
$('start').addEventListener('click', () => {
  if (player.dead) reset();
  overlay.style.display = 'none';
  running = true;
  renderer.domElement.focus();
});

function reset() {
  Object.assign(player, { hp: 100, kills: 0, items: 0, dead: false, cooldown: 0 });
  player.pos.set(0, 0, 3);
  for (const c of world.crates) {
    c.searched = false;
    c.mat.color.set('#ffffff');
  }
  for (const z of zombies) spawnZombie(z);
}

function die() {
  player.dead = true;
  running = false;
  overlay.querySelector('h1')!.textContent = '사망했습니다';
  overlay.querySelector('p')!.textContent = `좀비 ${player.kills}마리를 처치하고 물건 ${player.items}개를 찾았습니다.`;
  $('start').textContent = '다시 시작';
  overlay.style.display = 'flex';
}

// ───────────── 마우스가 가리키는 곳 ─────────────
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const cursorPoint = new THREE.Vector3();
let hoveredCrate: (typeof world.crates)[number] | null = null;

const LOOT = ['통조림 콩', '붕대', '생수 한 병', '건전지', '진통제', '초코바'];
function searchCrate(c: (typeof world.crates)[number]) {
  if (c.searched) return log('이미 뒤진 상자다.');
  c.searched = true;
  c.mat.color.set('#777');
  if (Math.random() < 0.25) return log('상자는 비어 있었다...');
  player.items++;
  log(`${LOOT[Math.floor(Math.random() * LOOT.length)]}을(를) 찾았다!`);
}

// ───────────── 매 프레임 갱신 ─────────────
const tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), rgt = new THREE.Vector3();
const PLAYER_R = 0.35, ZOMBIE_R = 0.35;

function update(dt: number) {
  controls.update(dt);
  controls.forward(fwd);
  controls.right(rgt);

  // 이동 (카메라가 보는 방향 기준)
  const k = controls.keys;
  const ix = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
  const iz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
  const move = tmp.copy(rgt).multiplyScalar(ix).addScaledVector(fwd, iz);
  if (move.lengthSq() > 0) {
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? 5.2 : 3.2;
    player.pos.addScaledVector(move.normalize(), speed * dt);
    pushOut(player.pos, PLAYER_R, world.obstacles);
  }

  // 바라보는 방향: 커서 쪽 (마우스 고정 방식은 화면 정면)
  hoveredCrate = null;
  if (controls.mode === 2) {
    player.facing.copy(fwd);
  } else {
    raycaster.setFromCamera(controls.ndc, camera);
    if (raycaster.ray.intersectPlane(groundPlane, cursorPoint)) {
      const d = tmp.subVectors(cursorPoint, player.pos).setY(0);
      if (d.lengthSq() > 0.09) player.facing.copy(d.normalize());
    }
    const hit = raycaster.intersectObjects(world.crates.map((c) => c.mesh))[0];
    if (hit) hoveredCrate = world.crates.find((c) => c.mesh === hit.object) ?? null;
  }
  for (const c of world.crates) c.mat.emissive.set(c === hoveredCrate && !c.searched ? '#4a3a18' : '#000000');
  renderer.domElement.style.cursor = hoveredCrate && hoveredCrate.mesh.position.distanceTo(player.pos) < 2.4 ? 'pointer' : 'crosshair';

  // 공격 / 수색
  player.cooldown -= dt;
  if (controls.attackPressed && player.cooldown <= 0) {
    let target = hoveredCrate && hoveredCrate.mesh.position.distanceTo(player.pos) < 2.4 ? hoveredCrate : null;
    if (controls.mode === 2)
      target = world.crates.find((c) => {
        const d = tmp.subVectors(c.mesh.position, player.pos).setY(0);
        return d.length() < 2.2 && d.normalize().dot(player.facing) > 0.6;
      }) ?? null;
    if (target) searchCrate(target);
    else swing();
  }
  controls.attackPressed = false;
  if (controls.rightTap) {
    log('(우클릭: 나중에 "열기 / 부수기" 같은 메뉴가 뜰 자리)');
    controls.rightTap = false;
  }

  updateZombies(dt);
  if (player.hp <= 0 && !player.dead) die();

  // 효과
  const sm = swingFx.material as THREE.MeshBasicMaterial;
  sm.opacity = Math.max(0, sm.opacity - dt * 4);
  noiseT += dt;
  const nm = noiseFx.material as THREE.MeshBasicMaterial;
  nm.opacity = Math.max(0, 0.6 * (1 - noiseT / 0.7));
  noiseFx.scale.setScalar(Math.max(0.01, noiseR * Math.min(1, noiseT / 0.7)));
}

function swing() {
  player.cooldown = 0.45;
  swingFx.position.set(player.pos.x, 0.05, player.pos.z);
  swingFx.rotation.y = Math.atan2(-player.facing.z, player.facing.x);
  (swingFx.material as THREE.MeshBasicMaterial).opacity = 0.55;
  let hit = false;
  for (const z of zombies) {
    if (z.dead) continue;
    const d = tmp.subVectors(z.pos, player.pos).setY(0);
    const dist = d.length();
    if (dist > 2 || d.normalize().dot(player.facing) < 0.34) continue;
    hit = true;
    z.hp--;
    z.flash = 0.15;
    z.knock.copy(d).multiplyScalar(7);
    z.chase = 6;
    if (z.hp <= 0) {
      z.dead = 0.0001;
      player.kills++;
      log('좀비를 쓰러뜨렸다.');
    }
  }
  makeNoise(hit ? 9 : 4);
}

function updateZombies(dt: number) {
  for (const z of zombies) {
    if (z.dead) {
      z.dead += dt;
      z.mat.opacity = Math.max(0, 1 - z.dead / 1.2);
      z.mesh.position.y = -z.dead * 0.4;
      z.shadow.visible = false;
      if (z.dead > 12) spawnZombie(z);
      continue;
    }
    const toP = tmp.subVectors(player.pos, z.pos).setY(0);
    const dist = toP.length();
    // 손전등 빛 안에 들어온 좀비는 멀리서도 플레이어를 알아챈다
    const inBeam = dist < 16 && toP.clone().normalize().dot(player.facing) < -0.9;
    if (!player.dead && (dist < 6 || inBeam)) z.chase = 5;

    const prev = z.pos.clone();
    if (z.chase > 0 && !player.dead) {
      z.chase -= dt;
      z.pos.addScaledVector(toP.normalize(), 1.6 * dt);
      if (dist < 0.9) player.hp -= 18 * dt;
    } else {
      z.wanderTime -= dt;
      if (z.wanderTime <= 0 || z.pos.distanceTo(z.wander) < 0.3) {
        z.wander.set(z.pos.x + (Math.random() * 2 - 1) * 6, 0, z.pos.z + (Math.random() * 2 - 1) * 6);
        z.wanderTime = 3 + Math.random() * 4;
      }
      const d = new THREE.Vector3().subVectors(z.wander, z.pos);
      if (d.lengthSq() > 0.01) z.pos.addScaledVector(d.normalize(), 0.5 * dt);
    }
    z.pos.addScaledVector(z.knock, dt);
    z.knock.multiplyScalar(Math.exp(-8 * dt));
    for (const o of zombies) {
      if (o === z || o.dead) continue;
      const sep = new THREE.Vector3().subVectors(z.pos, o.pos).setY(0);
      const l = sep.length();
      if (l > 0 && l < 0.7) z.pos.addScaledVector(sep, (0.7 - l) / l / 2);
    }
    pushOut(z.pos, ZOMBIE_R, world.obstacles);

    const moved = prev.sub(z.pos).negate();
    if (Math.abs(moved.dot(rgt)) > 0.001) z.mesh.scale.x = moved.dot(rgt) < 0 ? -1 : 1;
    z.flash = Math.max(0, z.flash - dt);
    z.mat.emissive.set(z.flash > 0 ? '#aa2020' : '#000000');
    z.mesh.position.copy(z.pos);
    z.shadow.position.set(z.pos.x, 0.03, z.pos.z);
  }
}

// ───────────── 화면 그리기 준비 ─────────────
const head = new THREE.Vector3();
const crossEl = $('cross');

function syncScene() {
  player.mesh.position.copy(player.pos);
  player.mesh.scale.x = player.facing.dot(rgt) < 0 ? -1 : 1;
  player.shadow.position.set(player.pos.x, 0.03, player.pos.z);

  head.set(player.pos.x, 1, player.pos.z);
  controls.placeCamera(camera, head);
  const fog = scene.fog as THREE.Fog;
  fog.near = controls.zoom + 4;
  fog.far = controls.zoom + 26;

  // 2D 그림이 항상 카메라를 향하게
  for (const b of world.billboards) b.quaternion.copy(camera.quaternion);

  moon.position.set(player.pos.x + 18, 30, player.pos.z + 8);
  moon.target.position.copy(player.pos);
  flashlight.position.set(player.pos.x, 1.3, player.pos.z).addScaledVector(player.facing, 0.3);
  flashlight.target.position.copy(player.pos).addScaledVector(player.facing, 6);
  lantern.position.set(player.pos.x, 1.8, player.pos.z);

  // 카메라와 플레이어 사이를 가리는 건물은 반투명하게
  const dir = tmp.subVectors(head, camera.position);
  const len = dir.length();
  raycaster.set(camera.position, dir.normalize());
  raycaster.far = len;
  const hits = new Set(raycaster.intersectObjects(world.fadeables.flatMap((f) => f.meshes)).map((h) => h.object));
  raycaster.far = Infinity;
  for (const f of world.fadeables) {
    const target = f.meshes.some((m) => hits.has(m)) ? 0.22 : 1;
    f.opacity += (target - f.opacity) * 0.2;
    for (const m of f.mats) {
      m.opacity = f.opacity;
      m.depthWrite = f.opacity > 0.95;
    }
  }

  // 마우스 고정 방식의 조준점
  if (controls.mode === 2) {
    const aim = tmp.copy(player.pos).addScaledVector(player.facing, 3.5).setY(0.8).project(camera);
    crossEl.style.left = `${((aim.x + 1) / 2) * window.innerWidth}px`;
    crossEl.style.top = `${((1 - aim.y) / 2) * window.innerHeight}px`;
  }

  ($('hp') as HTMLElement).style.width = `${Math.max(0, player.hp)}%`;
  $('kills').textContent = String(player.kills);
  $('items').textContent = String(player.items);
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (running) update(dt);
  else {
    controls.update(dt);
    controls.forward(fwd);
    controls.right(rgt);
  }
  syncScene();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();

// 자동 테스트용 (브라우저 콘솔에서 상태 확인)
(window as unknown as { game: unknown }).game = { player, zombies, controls };
