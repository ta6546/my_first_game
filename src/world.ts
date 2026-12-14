import * as THREE from 'three';
import { asphaltTexture, crateTexture, grassTexture, rand, roofTexture, sidingTexture, treeSprite } from './textures';

/** 위에서 본 사각형 충돌 영역 (x, z 평면) */
export interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** 카메라와 플레이어 사이를 가리면 반투명해지는 물체 (건물) */
export interface Fadeable {
  meshes: THREE.Mesh[];
  mats: THREE.MeshLambertMaterial[];
  opacity: number;
}

export interface Crate {
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  searched: boolean;
}

export interface World {
  obstacles: Box2[];
  fadeables: Fadeable[];
  crates: Crate[];
  billboards: THREE.Mesh[];
  ground: THREE.Mesh;
}

export const MAP_HALF = 46;

type Art = { tex: THREE.Texture; w: number; h: number };

/** 2D 그림을 3D 세계에 세운다. 발밑이 원점이라 회전해도 땅에 붙어 있다. */
export function billboard(art: Art, height: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry((height * art.w) / art.h, height);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.MeshLambertMaterial({ map: art.tex, alphaTest: 0.5, side: THREE.DoubleSide });
  return new THREE.Mesh(geo, mat);
}

function boxOf(obj: THREE.Object3D, pad = 0): Box2 {
  const b = new THREE.Box3().setFromObject(obj);
  return { minX: b.min.x - pad, maxX: b.max.x + pad, minZ: b.min.z - pad, maxZ: b.max.z + pad };
}

const HOUSE_COLORS = [
  ['#8c7a62', '#6e5f4b', '#5a2e2a'],
  ['#6f7f8a', '#55636c', '#2f3a44'],
  ['#9a8f74', '#7a7059', '#4b3b2e'],
  ['#7d6a6a', '#5f5050', '#3a3030'],
];

export function buildWorld(scene: THREE.Scene): World {
  const obstacles: Box2[] = [];
  const fadeables: Fadeable[] = [];
  const crates: Crate[] = [];
  const billboards: THREE.Mesh[] = [];

  // 땅
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF * 2 + 40, MAP_HALF * 2 + 40),
    new THREE.MeshLambertMaterial({ map: grassTexture() }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 도로 (십자 모양) + 중앙선
  const road = (w: number, d: number, y: number) => {
    const tex = asphaltTexture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(w / 2, d / 2);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: tex }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.receiveShadow = true;
    scene.add(m);
  };
  road(6, MAP_HALF * 2 + 40, 0.01);
  road(MAP_HALF * 2 + 40, 6, 0.015);
  const lineMat = new THREE.MeshLambertMaterial({ color: '#b89a3a' });
  for (let i = -MAP_HALF; i <= MAP_HALF; i += 3) {
    if (Math.abs(i) < 4) continue;
    for (const [w, d, x, z] of [
      [0.15, 1.4, 0, i],
      [1.4, 0.15, i, 0],
    ]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(x, 0.02, z);
      scene.add(l);
    }
  }

  // 집
  const houses: [number, number, number, number, number, 'n' | 's'][] = [
    [-13, -11, 8, 6, 3, 's'],
    [-26, -12, 9, 7, 3.2, 's'],
    [13, -11, 8, 6, 3, 's'],
    [27, -14, 12, 9, 4, 's'],
    [-13, 11, 8, 6, 3, 'n'],
    [-26, 13, 9, 8, 3.4, 'n'],
    [13, 12, 9, 7, 3, 'n'],
    [27, 11, 8, 6, 3, 'n'],
    [-12, -28, 10, 8, 3.2, 's'],
    [14, 28, 10, 8, 3.4, 'n'],
  ];
  const windowMat = new THREE.MeshLambertMaterial({ color: '#141c28' });
  houses.forEach(([x, z, w, d, h, door], i) => {
    const [wall, line, roof] = HOUSE_COLORS[i % HOUSE_COLORS.length];
    const wallTex = sidingTexture(wall, line);
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(Math.round(w / 2), Math.round(h / 1.5));
    const roofTex = roofTexture(roof);
    roofTex.wrapS = roofTex.wrapT = THREE.RepeatWrapping;
    roofTex.repeat.set(3, 2);

    const mats = [
      new THREE.MeshLambertMaterial({ map: wallTex, transparent: true }),
      new THREE.MeshLambertMaterial({ map: roofTex, transparent: true }),
      windowMat.clone(),
      new THREE.MeshLambertMaterial({ color: '#4a3020', transparent: true }),
      // 몇몇 창문은 불이 켜져 있다
      new THREE.MeshLambertMaterial({ color: '#2a2010', emissive: '#d8a050', emissiveIntensity: 0.9, transparent: true }),
    ];
    mats[2].transparent = true;
    const meshes: THREE.Mesh[] = [];
    const add = (m: THREE.Mesh) => {
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
      meshes.push(m);
      return m;
    };

    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats[0])).position.set(x, h / 2, z);

    const roofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    roofGeo.rotateY(Math.PI / 4);
    const r = add(new THREE.Mesh(roofGeo, mats[1]));
    r.scale.set(w + 0.6, 1.8, d + 0.6);
    r.position.set(x, h + 0.9, z);

    // 창문: 긴 벽 양쪽
    const lit = rand() < 0.4;
    for (const side of [-1, 1]) {
      for (let wx = -w / 2 + 1.6; wx <= w / 2 - 1.2; wx += 2.6) {
        const isDoorSpot = (door === 'n' ? side === -1 : side === 1) && Math.abs(wx) < 1.4;
        if (isDoorSpot) continue;
        const win = add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.9, 0.08), lit && rand() < 0.5 ? mats[4] : mats[2]));
        win.position.set(x + wx, h * 0.55, z + side * (d / 2 + 0.02));
        win.castShadow = false;
      }
    }
    // 문
    const ds = door === 'n' ? -1 : 1;
    const dr = add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 2, 0.08), mats[3]));
    dr.position.set(x, 1, z + ds * (d / 2 + 0.03));

    obstacles.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
    fadeables.push({ meshes, mats, opacity: 1 });

    // 문 앞 상자
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.8, 0.8),
      new THREE.MeshLambertMaterial({ map: crateTexture() }),
    );
    crate.position.set(x + w / 2 - 1.2, 0.4, z + ds * (d / 2 + 1));
    crate.castShadow = crate.receiveShadow = true;
    scene.add(crate);
    obstacles.push(boxOf(crate));
    crates.push({ mesh: crate, mat: crate.material as THREE.MeshLambertMaterial, searched: false });
  });

  // 버려진 자동차
  const cars: [number, number, number, string][] = [
    [-7, 1.5, 1.45, '#6a3a32'],
    [9, -1.2, 1.7, '#3e5a6e'],
    [1.5, 16, 0.1, '#6e6a4a'],
    [-1.8, -22, -0.2, '#4a4a52'],
    [30, 1.2, 1.6, '#5a2a2a'],
  ];
  for (const [x, z, rot, color] of cars) {
    const g = new THREE.Group();
    const body = new THREE.MeshLambertMaterial({ color });
    const glass = new THREE.MeshLambertMaterial({ color: '#1a222c' });
    const tire = new THREE.MeshLambertMaterial({ color: '#111' });
    const parts: [THREE.BoxGeometry, THREE.Material, number, number, number][] = [
      [new THREE.BoxGeometry(2, 0.7, 4.2), body, 0, 0.6, 0],
      [new THREE.BoxGeometry(1.8, 0.65, 2.2), glass, 0, 1.25, -0.2],
      [new THREE.BoxGeometry(1.85, 0.1, 2), body, 0, 1.6, -0.2],
    ];
    for (const wz of [-1.3, 1.3]) for (const wx of [-1, 1]) parts.push([new THREE.BoxGeometry(0.3, 0.6, 0.7), tire, wx, 0.3, wz]);
    for (const [geo, mat, px, py, pz] of parts) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    scene.add(g);
    obstacles.push(boxOf(g, -0.2));
  }

  // 나무 (2D 그림)
  const treeArt = treeSprite();
  const trees: THREE.Vector2[] = [];
  const blocked = (x: number, z: number) =>
    Math.abs(x) < 5 ||
    Math.abs(z) < 5 ||
    obstacles.some((b) => x > b.minX - 2.5 && x < b.maxX + 2.5 && z > b.minZ - 2.5 && z < b.maxZ + 2.5) ||
    trees.some((t) => (t.x - x) ** 2 + (t.y - z) ** 2 < 9);
  for (let tries = 0; trees.length < 55 && tries < 2000; tries++) {
    const x = (rand() * 2 - 1) * (MAP_HALF - 1);
    const z = (rand() * 2 - 1) * (MAP_HALF - 1);
    if (blocked(x, z)) continue;
    trees.push(new THREE.Vector2(x, z));
    const t = billboard(treeArt, 4 + rand() * 1.5);
    t.position.set(x, 0, z);
    scene.add(t);
    billboards.push(t);
    obstacles.push({ minX: x - 0.35, maxX: x + 0.35, minZ: z - 0.35, maxZ: z + 0.35 });
  }

  // 맵 바깥으로 못 나가게 하는 보이지 않는 벽
  const H = MAP_HALF, T = 5;
  obstacles.push(
    { minX: -H - T, maxX: H + T, minZ: -H - T, maxZ: -H },
    { minX: -H - T, maxX: H + T, minZ: H, maxZ: H + T },
    { minX: -H - T, maxX: -H, minZ: -H, maxZ: H },
    { minX: H, maxX: H + T, minZ: -H, maxZ: H },
  );

  return { obstacles, fadeables, crates, billboards, ground };
}

/** 원(캐릭터)이 사각형(벽)에 겹치면 밖으로 밀어낸다. 벽을 따라 미끄러지는 효과가 난다. */
export function pushOut(p: THREE.Vector3, r: number, obstacles: Box2[]) {
  for (const b of obstacles) {
    const cx = Math.min(Math.max(p.x, b.minX), b.maxX);
    const cz = Math.min(Math.max(p.z, b.minZ), b.maxZ);
    const dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      p.x = cx + (dx / d) * r;
      p.z = cz + (dz / d) * r;
    } else {
      const l = p.x - b.minX, rr = b.maxX - p.x, t = p.z - b.minZ, bt = b.maxZ - p.z;
      const m = Math.min(l, rr, t, bt);
      if (m === l) p.x = b.minX - r;
      else if (m === rr) p.x = b.maxX + r;
      else if (m === t) p.z = b.minZ - r;
      else p.z = b.maxZ + r;
    }
  }
}
