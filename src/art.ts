import Phaser from 'phaser';

// 모든 그림은 코드로 그린 임시 도트. 나중에 같은 이름(key)의 이미지 파일로 바꿔 끼우면 된다.

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function canvas(scene: Phaser.Scene, key: string, w: number, h: number) {
  const tex = scene.textures.createCanvas(key, w, h)!;
  // 화면 없는 자동 테스트에서는 GPU에 올리는 단계(refresh)를 건너뛴다
  if (scene.game.config.renderType === Phaser.HEADLESS) tex.refresh = () => tex;
  return { tex, ctx: tex.getContext() };
}

/** 문자 배열로 그린 도트. '.'은 투명 */
function pixel(scene: Phaser.Scene, key: string, rows: string[], pal: Record<string, string>) {
  const w = Math.max(...rows.map((r) => r.length));
  const { tex, ctx } = canvas(scene, key, w, rows.length);
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) {
      const c = pal[r[x]];
      if (c) {
        ctx.fillStyle = c;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  });
  tex.refresh();
}

const HERO_PAL: Record<string, string> = {
  skin: '#e8b68c', skinD: '#c98f68', hair: '#2f3d52', eye: '#1a1a22', mouth: '#9a5a48',
  hood: '#3f8f8a', hoodD: '#2f6d69', pants: '#38405a', pantsD: '#2a3046', shoe: '#1c1c24', out: '#100c18',
};

type Draw = {
  R: (col: string, x: number, y: number, w: number, h: number, r?: number) => void;
  O: (col: string, x: number, y: number, rx: number, ry?: number) => void;
  c: CanvasRenderingContext2D;
};

/**
 * 모양으로 그린 뒤 도트로 바꾼다: 100 단위 좌표에 그리고, 투명/불투명을 자르고,
 * 색을 팔레트에 맞추고, 1px 테두리(팔레트 마지막 색)를 두른다.
 */
function shaped(scene: Phaser.Scene, key: string, W: number, H: number, palObj: Record<string, string>, draw: (d: Draw) => void) {
  const { tex, ctx: c } = canvas(scene, key, W, H);
  c.save();
  c.scale(W / 100, H / 100);
  const R: Draw['R'] = (col, x, y, w, h, r = 0) => {
    c.fillStyle = palObj[col]; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  };
  const O: Draw['O'] = (col, x, y, rx, ry = rx) => {
    c.fillStyle = palObj[col]; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
  };
  draw({ R, O, c });
  c.restore();

  const pal = Object.values(palObj).map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const img = c.getImageData(0, 0, W, H), d = img.data;
  const solid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (d[i * 4 + 3] < 110) { d[i * 4 + 3] = 0; continue; }
    solid[i] = 1;
    let best = pal[0], bd = Infinity;
    for (const q of pal) {
      const e = (q[0] - d[i * 4]) ** 2 + (q[1] - d[i * 4 + 1]) ** 2 + (q[2] - d[i * 4 + 2]) ** 2;
      if (e < bd) { bd = e; best = q; }
    }
    d.set([...best, 255], i * 4);
  }
  const out = pal[pal.length - 1];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (solid[i]) continue;
    if ((x > 0 && solid[i - 1]) || (x < W - 1 && solid[i + 1]) || (y > 0 && solid[i - W]) || (y < H - 1 && solid[i + W])) d.set([...out, 255], i * 4);
  }
  c.putImageData(img, 0, 0);
  tex.refresh();
}

/** 플레이어: 64px 도트 (임시). 게임 안에서는 1/3로 줄여 그린다 (64px = 타일 1.33칸) */
function hero(scene: Phaser.Scene) {
  shaped(scene, 'player', 64, 64, HERO_PAL, ({ R, O, c }) => {
    R('pants', 37, 62, 12, 30, 2); R('pants', 51, 62, 12, 30, 2); R('pantsD', 57, 62, 6, 30, 2);
    R('shoe', 34, 89, 16, 8, 3); R('shoe', 50, 89, 16, 8, 3);
    R('hood', 22, 38, 11, 28, 5); R('hoodD', 67, 38, 11, 28, 5);
    O('skin', 27.5, 68, 5); O('skinD', 72.5, 68, 5);
    R('hood', 31, 35, 38, 32, 6); R('hoodD', 54, 35, 15, 32, 6);
    R('skinD', 45, 30, 10, 7);
    O('skin', 50, 20, 13, 14);
    R('hair', 37, 6, 26, 9, 6); R('hair', 37, 9, 5, 11, 2); R('hair', 58, 9, 5, 9, 2);
    R('eye', 43, 20, 3.4, 4, 1); R('eye', 54, 20, 3.4, 4, 1);
    c.strokeStyle = HERO_PAL.mouth; c.lineWidth = 1.4; c.beginPath(); c.moveTo(46, 28); c.lineTo(54, 28); c.stroke();
  });
}

const BRUTE_PAL: Record<string, string> = {
  skin: '#6a5878', skinD: '#4a3c58', horn: '#d8ccb0', eye: '#ff4848', cloth: '#4a3426', clothD: '#33241a', out: '#100c18',
};

/** 대검 괴물: 96px 도트 (임시). 1/3로 줄이면 타일 2칸. 오른쪽을 본다 */
function brute(scene: Phaser.Scene) {
  shaped(scene, 'brute', 96, 96, BRUTE_PAL, ({ R, O, c }) => {
    // 다리
    R('skinD', 32, 70, 14, 24, 4); R('skin', 54, 70, 14, 24, 4);
    // 허리천
    R('cloth', 28, 62, 44, 14, 3); R('clothD', 50, 62, 22, 14, 3);
    // 뒤쪽 팔
    R('skinD', 18, 34, 13, 30, 6);
    // 몸통 (구부정하게 큰 덩치)
    O('skin', 50, 46, 26, 22); O('skinD', 60, 50, 14, 16);
    // 머리 (몸통 앞쪽, 낮게)
    O('skin', 62, 26, 13, 12);
    // 뿔
    c.fillStyle = BRUTE_PAL.horn;
    c.beginPath(); c.moveTo(52, 20); c.lineTo(42, 6); c.lineTo(56, 16); c.fill();
    c.beginPath(); c.moveTo(68, 18); c.lineTo(76, 4); c.lineTo(73, 20); c.fill();
    // 눈
    R('eye', 63, 24, 4, 3, 1); R('eye', 70, 24, 4, 3, 1);
    // 앞쪽 팔 (대검을 쥐는 손)
    R('skin', 66, 38, 13, 26, 6); O('skinD', 73, 64, 7);
  });
}

/** 대검: 손잡이가 아래, 날 끝이 위. 1/3로 줄이면 약 1.3칸 */
function greatsword(scene: Phaser.Scene) {
  const pal = { blade: '#b8bcc8', edge: '#eef0f6', guard: '#7a5a2a', grip: '#3a2a1a', out: '#100c18' };
  shaped(scene, 'greatsword', 16, 64, pal, ({ R, c }) => {
    R('grip', 40, 82, 20, 16, 4);
    R('guard', 5, 74, 90, 9, 3);
    R('blade', 22, 10, 56, 66);
    R('edge', 50, 10, 22, 66);
    c.fillStyle = pal.edge; c.beginPath(); c.moveTo(22, 11); c.lineTo(50, 0); c.lineTo(78, 11); c.fill();
  });
}

/** 검 (플레이어용, 임시): 손잡이가 아래, 날 끝이 위. 1/3로 줄이면 약 0.8칸 */
function sword(scene: Phaser.Scene) {
  const pal = { blade: '#c4c8d4', edge: '#f2f4fa', guard: '#b08a3a', grip: '#5a3a22', out: '#100c18' };
  shaped(scene, 'sword', 12, 40, pal, ({ R, c }) => {
    R('grip', 38, 80, 24, 18, 4);
    R('guard', 4, 72, 92, 9, 3);
    R('blade', 26, 10, 48, 64);
    R('edge', 50, 10, 20, 64);
    c.fillStyle = pal.edge; c.beginPath(); c.moveTo(26, 11); c.lineTo(50, 0); c.lineTo(74, 11); c.fill();
  });
}

/** 나무 방패 (임시): 둥근 나무판 + 쇠테 + 가운데 쇠붙이. 1/3로 줄이면 반 칸 */
function shield(scene: Phaser.Scene) {
  const pal = { wood: '#9a6a3a', woodD: '#7a5028', rim: '#8a8a96', boss: '#c4c4cc', out: '#100c18' };
  shaped(scene, 'shield', 24, 24, pal, ({ O, R }) => {
    O('rim', 50, 50, 48);
    O('wood', 50, 50, 40);
    R('woodD', 36, 12, 8, 76); R('woodD', 58, 12, 8, 76);
    O('boss', 50, 50, 12);
  });
}

export function makeArt(scene: Phaser.Scene) {
  hero(scene);
  brute(scene);
  greatsword(scene);
  sword(scene);
  shield(scene);

  // 흙먼지 (구르기)
  pixel(scene, 'dust', ['.d.', 'ddd', '.d.'], { d: '#8a8798' });
  // 거점: 허수아비
  pixel(scene, 'dummy', [
    '....yyyy....',
    '...yyyyyy...',
    '...yxyyxy...',
    '...yyyyyy...',
    '....yyyy....',
    '.....ww.....',
    'wwwwwwwwwwww',
    '..ccccccc...',
    '..cyycyyc...',
    '..ccccccc...',
    '..cyyyyyc...',
    '...ccccc....',
    '.....ww.....',
    '.....ww.....',
    '.....ww.....',
    '....wwww....',
  ], { y: '#d8b860', x: '#3a2a20', w: '#7a5a32', c: '#a84040' });

  // 휘두르기 궤적: 초승달 모양
  {
    const { tex, ctx } = canvas(scene, 'slash', 34, 40);
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 34; x++) {
        const dx = x - 4, dy = y - 20, r = Math.hypot(dx, dy), a = Math.abs(Math.atan2(dy, dx));
        if (r < 16 || r > 29 || a > 1.05) continue;
        ctx.fillStyle = r > 25 ? '#ffffff' : r > 21 ? '#d8f4ff' : '#7fc8e8';
        ctx.globalAlpha = r > 21 ? 1 : 0.6;
        ctx.fillRect(x, y, 1, 1);
      }
    tex.refresh();
  }

  // 바닥: 갈라진 콘크리트 3종 (가끔 보랏빛 균열)
  for (let v = 0; v < 3; v++) {
    const { tex, ctx } = canvas(scene, `floor${v}`, 16, 16);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const n = rand();
        ctx.fillStyle = n < 0.15 ? '#3b3a44' : n < 0.85 ? '#43424d' : '#4a4955';
        ctx.fillRect(x, y, 1, 1);
      }
    ctx.fillStyle = '#383741';
    ctx.fillRect(0, 15, 16, 1);
    ctx.fillRect(15, 0, 1, 16);
    if (v === 1) {
      ctx.fillStyle = '#2e2d36';
      for (let i = 0, x = 3, y = 4; i < 8; i++, x++, y += rand() < 0.5 ? 1 : 0) ctx.fillRect(x, y, 1, 1);
    }
    if (v === 2) {
      ctx.fillStyle = '#7a3fc0';
      for (let i = 0, x = 4, y = 9; i < 7; i++, x++, y += rand() < 0.5 ? -1 : 1) ctx.fillRect(x, y, 1, 1);
    }
    tex.refresh();
  }

  // 벽: 윗면(밝음) + 앞면(벽돌)
  {
    const { tex, ctx } = canvas(scene, 'wall', 16, 16);
    ctx.fillStyle = '#7d7a8c';
    ctx.fillRect(0, 0, 16, 6);
    ctx.fillStyle = '#9592a6';
    ctx.fillRect(0, 0, 16, 1);
    ctx.fillStyle = '#4b4757';
    ctx.fillRect(0, 6, 16, 10);
    ctx.fillStyle = '#3c3946';
    for (const y of [6, 10, 14]) ctx.fillRect(0, y, 16, 1);
    for (const [x, y] of [[4, 7], [12, 7], [0, 11], [8, 11], [4, 15], [12, 15]]) ctx.fillRect(x, y, 1, 3);
    tex.refresh();
  }

  // 문: 닫힘(보랏빛 봉인). 탑 입구는 지금 막혀 있다
  {
    const { tex, ctx } = canvas(scene, 'door_closed', 16, 16);
    ctx.fillStyle = '#2a1840';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#9b4dff';
    for (let y = 0; y < 16; y += 3) ctx.fillRect((y * 5) % 16, y, 6, 1);
    ctx.fillStyle = '#c99bff';
    ctx.fillRect(0, 0, 16, 1);
    tex.refresh();
  }
}
