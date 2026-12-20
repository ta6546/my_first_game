import Phaser from 'phaser';
import { COLS, DOOR, HUB, OY, ROWS, T, ZOOM } from './shared';

/** 방 만들기: 거점 범위만 바닥, 가장자리 벽, 위쪽의 막힌 탑 입구. grid는 1=벽, 0=바닥 */
export function buildRoom(scene: Phaser.Scene) {
  const grid: number[][] = Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => (r === 0 || r > HUB.r1 || c < HUB.c0 || c > HUB.c1 ? 1 : 0)),
  );
  const walls = scene.physics.add.staticGroup();
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const x = c * T + T / 2, y = OY + r * T + T / 2;
      const edge = grid[r][c] && [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dr, dc]) => grid[r + dr]?.[c + dc] === 0);
      if (r === 0 && DOOR.includes(c)) {
        // 탑 입구: 지금은 막혀 있다
        walls.add(scene.add.image(x, y, 'door_closed').setDepth(y + 8));
      } else if (grid[r][c]) {
        // 바깥쪽 벽은 그리지 않는다 (가장자리만)
        if (edge) walls.add(scene.add.image(x, y, 'wall').setDepth(y + 8));
      } else {
        const v = Math.random();
        scene.add.image(x, y, v < 0.04 ? 'floor2' : v < 0.15 ? 'floor1' : 'floor0').setDepth(-1000);
      }
    }
  walls.refresh();
  return { grid, walls };
}

/** 카메라 배율과 경계를 정한다. 방이 화면보다 작으면 가운데에 둔다 */
export function applyView(scene: Phaser.Scene) {
  const vw = scene.scale.width / ZOOM, vh = scene.scale.height / ZOOM;
  const b = { x: (HUB.c0 - 1) * T, y: 0, w: (HUB.c1 - HUB.c0 + 3) * T, h: OY + (HUB.r1 + 2) * T };
  if (b.w < vw) { b.x -= (vw - b.w) / 2; b.w = vw; }
  if (b.h < vh) { b.y -= (vh - b.h) / 2; b.h = vh; }
  scene.cameras.main.setZoom(ZOOM).setBounds(b.x, b.y, b.w, b.h);
}
