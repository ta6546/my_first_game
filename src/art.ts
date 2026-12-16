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

/**
 * 플레이어: 64px 도트 (임시). 게임 안에서는 1/3로 줄여 그린다 (64px = 타일 1.33칸).
 * 모양으로 그린 뒤 투명/불투명을 자르고, 색을 팔레트에 맞추고, 테두리를 두른다.
 */
function hero(scene: Phaser.Scene) {
  const N = 64;
  const { tex, ctx: c } = canvas(scene, 'player', N, N);
  c.save();
  c.scale(N / 100, N / 100);
  const R = (col: string, x: number, y: number, w: number, h: number, r = 0) => {
    c.fillStyle = HERO_PAL[col]; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  };
  const O = (col: string, x: number, y: number, rx: number, ry = rx) => {
    c.fillStyle = HERO_PAL[col]; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
  };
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
  c.restore();

  const pal = Object.values(HERO_PAL).map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const img = c.getImageData(0, 0, N, N), d = img.data;
  const solid = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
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
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    if (solid[i]) continue;
    if ((x > 0 && solid[i - 1]) || (x < N - 1 && solid[i + 1]) || (y > 0 && solid[i - N]) || (y < N - 1 && solid[i + N])) d.set([...out, 255], i * 4);
  }
  c.putImageData(img, 0, 0);
  tex.refresh();
}

export function makeArt(scene: Phaser.Scene) {
  hero(scene);

  // 잡귀: 작고 빠른 그림자 괴물
  pixel(scene, 'imp', [
    '..k......k..',
    '..kk....kk..',
    '..kkkkkkkk..',
    '.kkkkkkkkkk.',
    '.kkeekkeekk.',
    '.kkkkkkkkkk.',
    'kkkkmmmmkkkk',
    'kkkkkkkkkkkk',
    '.kkkkkkkkkk.',
    '.k.kk..kk.k.',
    '.k..k..k..k.',
  ], { k: '#3a2a52', e: '#ff5ad8', m: '#9b4dff' });

  // 덩치: 느리고 강한 돌덩이 괴물
  pixel(scene, 'brute', [
    '......gggggggg......',
    '.....gggggggggg.....',
    '.....ggeggggegg.....',
    '.....gggggggggg.....',
    '......gmmmmmmg......',
    '...gggggggggggggg...',
    '..gggGggggggggGggg..',
    '.gggGGgggcgggGGggg..',
    '.ggGGgggcggggGGggg..',
    '.gg.GggggcgggGg.gg..',
    '.gg.GgggggcggGg.gg..',
    '.hh.GggggggggGg.hh..',
    '.hh..gggggggggg.hh..',
    '.....ggg....ggg.....',
    '.....ggg....ggg.....',
    '....GGGG....GGGG....',
  ], { g: '#6b6478', G: '#4a4456', e: '#ffcc33', m: '#2a1f2a', c: '#b45cff', h: '#7d7690' });

  // 문지기: 1층 보스. 탑이 만들어 낸 돌 경비병, 가슴에 균열이 빛난다
  pixel(scene, 'boss', [
    '........GGGGGGGG........',
    '.......GggggggggG.......',
    '......GggeeggeeggG......',
    '......GgggggggggggG.....',
    '.......GgmmmmmmgG.......',
    '....GGGGggggggggGGGG....',
    '..GGggggggggggggggggGG..',
    '.GgggGggggccggggGggggG..',
    'GgggGGgggcCCcgggGGgggG..',
    'GggGGgggcCwwCcgggGGggG..',
    'GggG.GgggcCCcgggG.GggG..',
    'hhh..GggggccggggG..hhh..',
    'hhh..GgggggggggggG.hhh..',
    'hh...GggggggggggG...hh..',
    '.....GGggggggggGG.......',
    '......GggG..GggG........',
    '......GggG..GggG........',
    '......GggG..GggG........',
    '.....GGGGG..GGGGG.......',
  ], { g: '#5c566c', G: '#38334a', e: '#ff5ad8', m: '#1a1422', c: '#9b4dff', C: '#c88cff', w: '#ffffff', h: '#8a849c' });
  // 문 위 보상 아이콘
  pixel(scene, 'i_heal', ['..www..', '..wrw..', 'wwwrwww', 'wrrrrrw', 'wwwrwww', '..wrw..', '..www..'], { w: '#f0ece0', r: '#e04848' });
  pixel(scene, 'i_maxhp', ['.rr.rr.', 'rrrrrrr', 'rrrwrrr', 'rrwwwrr', '.rrwrr.', '..rrr..', '...r...'], { r: '#e04848', w: '#ffffff' });

  pixel(scene, 'alert', ['.rr.', '.rr.', '.rr.', '.rr.', '....', '.rr.'], { r: '#ff4040' });
  pixel(scene, 'star', ['..y..', '.yyy.', 'yyyyy', '.yyy.', '..y..'], { y: '#ffe680' });
  pixel(scene, 'spark', [
    '....w....',
    '....w....',
    '..w.w.w..',
    '...www...',
    'wwwwwwwww',
    '...www...',
    '..w.w.w..',
    '....w....',
    '....w....',
  ], { w: '#ffffff' });
  pixel(scene, 'bit', ['ww', 'ww'], { w: '#ffffff' });
  // 권총 (오른쪽을 겨눈 모양), 총알, 총구 불꽃, 흙먼지
  pixel(scene, 'gun', ['gggggg.', 'gGGGGGg', '.gg....', '.gg....'], { g: '#26262e', G: '#5c5c6a' });
  pixel(scene, 'bullet', ['yyyy', 'yyyy'], { y: '#ffe680' });
  pixel(scene, 'muzzle', ['..w..', '.wyw.', 'wyyyw', '.wyw.', '..w..'], { w: '#fff4c0', y: '#ffd040' });
  pixel(scene, 'dust', ['.d.', 'ddd', '.d.'], { d: '#8a8798' });
  // 근접 무기: 각목, 식칼 (오른쪽을 향한 모양)
  pixel(scene, 'bat', ['hhhwwwwwwww', 'hhhwwwwwwwW', '...WWWWWWW.'], { h: '#5a3a22', w: '#b08850', W: '#8a6a3a' });
  pixel(scene, 'knife', ['hhh.sssss.', 'hhhssssssS', '....SSSS..'], { h: '#3a2a20', s: '#e0e4ec', S: '#a0a8b8' });
  // 거점: 게시판, 허수아비
  pixel(scene, 'board', [
    '.bbbbbbbbbbbbbb.',
    'bppppppppppppppb',
    'bpwwwp.pyyp.wwpb',
    'bpwwwp.pyyp.wwpb',
    'bp...pwwwwp....b',
    'bpyy.pwwwwp.wwpb',
    'bpyy.p....p.wwpb',
    'bppppppppppppppb',
    '.bbbbbbbbbbbbbb.',
    '...bb......bb...',
    '...bb......bb...',
    '...bb......bb...',
  ], { b: '#5a3a22', p: '#a07a4a', w: '#e8e4d8', y: '#e8c45a' });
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

  // 문: 닫힘(보랏빛 봉인) / 열림(어두운 통로)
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
  {
    const { tex, ctx } = canvas(scene, 'door_open', 16, 16);
    ctx.fillStyle = '#0c0b12';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#1b1a26';
    ctx.fillRect(0, 12, 16, 4);
    tex.refresh();
  }
}
