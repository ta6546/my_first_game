import * as THREE from 'three';

// 모든 그래픽은 코드로 직접 그린 픽셀 아트다. 나중에 실제 그림 파일로 바꿔 끼울 수 있다.

let seed = 12345;
/** 매번 같은 결과가 나오는 난수 (맵과 텍스처가 실행할 때마다 바뀌지 않게) */
export function rand() {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}

function toTexture(c: HTMLCanvasElement, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat !== 1) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** 여러 색 중 하나를 골라 점을 흩뿌린 바탕 (풀, 아스팔트 등) */
function noise(size: number, colors: string[], repeat: number) {
  const [c, g] = canvas(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      g.fillStyle = colors[Math.floor(rand() * colors.length)];
      g.fillRect(x, y, 1, 1);
    }
  return [c, g, repeat] as const;
}

export function grassTexture() {
  const [c, , r] = noise(64, ['#2c3d22', '#2f4224', '#33472a', '#283920', '#3a4f2c'], 60);
  return toTexture(c, r);
}

export function asphaltTexture() {
  const [c, g] = noise(32, ['#2b2d31', '#2f3135', '#27292c', '#34363a'], 1);
  // 금 간 자국
  g.fillStyle = '#1e1f22';
  for (let i = 0; i < 6; i++) g.fillRect(Math.floor(rand() * 32), Math.floor(rand() * 32), 1 + Math.floor(rand() * 3), 1);
  return toTexture(c);
}

export function sidingTexture(base: string, line: string) {
  const [c, g] = canvas(32, 32);
  g.fillStyle = base;
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = line;
  for (let y = 3; y < 32; y += 4) g.fillRect(0, y, 32, 1);
  for (let i = 0; i < 20; i++) {
    g.fillStyle = rand() < 0.5 ? '#00000022' : '#ffffff11';
    g.fillRect(Math.floor(rand() * 32), Math.floor(rand() * 32), 2, 1);
  }
  return toTexture(c);
}

export function roofTexture(base: string) {
  const [c, g] = canvas(32, 32);
  g.fillStyle = base;
  g.fillRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y += 4) {
    g.fillStyle = '#00000044';
    g.fillRect(0, y, 32, 1);
    const off = (y / 4) % 2 ? 0 : 4;
    for (let x = off; x < 32; x += 8) g.fillRect(x, y, 1, 4);
  }
  return toTexture(c);
}

export function crateTexture() {
  const [c, g] = canvas(16, 16);
  g.fillStyle = '#7a5a34';
  g.fillRect(0, 0, 16, 16);
  g.fillStyle = '#5c4226';
  for (let y = 0; y < 16; y += 5) g.fillRect(0, y, 16, 1);
  g.fillRect(0, 0, 1, 16);
  g.fillRect(15, 0, 1, 16);
  g.fillStyle = '#8f6c40';
  for (let i = 0; i < 2; i++) g.fillRect(1, 2 + i * 1, 14, 1);
  return toTexture(c);
}

/** 문자 배열로 그린 픽셀 아트를 텍스처로 만든다. '.'은 투명. */
function pixelArt(rows: string[], pal: Record<string, string>) {
  const w = Math.max(...rows.map((r) => r.length));
  const [c, g] = canvas(w, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = pal[row[x]];
      if (col) {
        g.fillStyle = col;
        g.fillRect(x, y, 1, 1);
      }
    }
  });
  return { tex: toTexture(c), w, h: rows.length };
}

export function playerSprite() {
  return pixelArt(
    [
      '......hhhh......',
      '.....hhhhhh.....',
      '.....hsssss.....',
      '.....sesses.....',
      '.....ssssss.....',
      '......ssss......',
      '....kjjjjjjk....',
      '...kjjjjjjjjk...',
      '...jjJjjjjJjj...',
      '...jjJjjjjJjjw..',
      '...jjJjjjjJjjw..',
      '...ss.jjjj.ssw..',
      '......JJJJ...w..',
      '.....pppppp..w..',
      '.....pp..pp.....',
      '.....pp..pp.....',
      '.....pp..pp.....',
      '.....pp..pp.....',
      '.....bb..bb.....',
      '....bbb..bbb....',
    ],
    { h: '#3b2a1e', s: '#e0b48a', e: '#1a1010', j: '#3a6ea5', J: '#2a4f78', k: '#6b5235', p: '#2b2b33', b: '#16161a', w: '#9a7a46' },
  );
}

/** 등 뒤에서 본 플레이어 (가방을 멘 뒷모습) */
export function playerBackSprite() {
  return pixelArt(
    [
      '......hhhh......',
      '.....hhhhhh.....',
      '.....hhhhhh.....',
      '.....hhhhhh.....',
      '.....shhhhs.....',
      '......ssss......',
      '....jjjjjjjj....',
      '...jjkkkkkkjj...',
      '...jjkKKKKkjj...',
      '..wjjkKkkKkjj...',
      '..wjjkkkkkkjj...',
      '..wss.kkkk.ss...',
      '..w...JJJJ......',
      '..w..pppppp.....',
      '.....pp..pp.....',
      '.....pp..pp.....',
      '.....pp..pp.....',
      '.....pp..pp.....',
      '.....bb..bb.....',
      '....bbb..bbb....',
    ],
    { h: '#3b2a1e', s: '#d0a47a', j: '#3a6ea5', J: '#2a4f78', k: '#6b5235', K: '#54401f', p: '#2b2b33', b: '#16161a', w: '#9a7a46' },
  );
}

export function zombieSprite() {
  return pixelArt(
    [
      '.....hh.h.......',
      '.....hgggh......',
      '.....gggggg.....',
      '.....geggeg.....',
      '.....gggggg.....',
      '.....gGrrGg.....',
      '......gggg......',
      '..ggttttttttgg..',
      '..g.tTttrtTt.g..',
      '....tTtrrtTt....',
      '....tTttttTt....',
      '....ttTtttrt....',
      '.....tt.tttt....',
      '.....pppppp.....',
      '.....pp..pp.....',
      '.....pp...p.....',
      '.....pp..pp.....',
      '....ppp..pp.....',
      '....GG...GG.....',
    ],
    { h: '#2e2a24', g: '#7fa86a', G: '#4f6b44', e: '#e8e070', r: '#8b1e1e', t: '#8a8577', T: '#6c6860', p: '#3a3a4a' },
  );
}

/** 둥근 잎이 겹친 픽셀 나무 */
export function treeSprite() {
  const W = 24, H = 34;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#4a3322';
  g.fillRect(10, 24, 4, 10);
  g.fillStyle = '#3a271a';
  g.fillRect(10, 24, 1, 10);
  const blobs = [
    [12, 10, 8],
    [7, 16, 6],
    [17, 16, 6],
    [12, 19, 6],
  ];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const inside = blobs.some(([bx, by, r]) => (x - bx) ** 2 + (y - by) ** 2 < r * r);
      if (!inside) continue;
      const light = (W - x + (H - y) * 0.3) / W + rand() * 0.35;
      g.fillStyle = light > 1.05 ? '#3f6a32' : light > 0.75 ? '#2e5226' : '#213d1d';
      g.fillRect(x, y, 1, 1);
    }
  return { tex: toTexture(c), w: W, h: H };
}
