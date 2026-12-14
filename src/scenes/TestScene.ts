import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../config';

// 개발 환경이 잘 동작하는지 확인하기 위한 임시 장면.
// 방향키/WASD로 사각형을 움직이고, F 키로 전체화면을 전환한다.
export class TestScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;
  private readonly speed = 300;

  constructor() {
    super('Test');
  }

  create() {
    this.add
      .text(GAME_WIDTH / 2, 80, 'My First Game', { fontFamily: 'sans-serif', fontSize: '48px', color: '#ffffff' })
      .setOrigin(0.5);
    this.add
      .text(GAME_WIDTH / 2, 140, '방향키 / WASD: 이동    F: 전체화면', {
        fontFamily: 'sans-serif',
        fontSize: '20px',
        color: '#a0a4c0',
      })
      .setOrigin(0.5);
    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 50, '키보드가 안 먹히면 게임 화면을 한 번 탭/클릭하세요', {
        fontFamily: 'sans-serif',
        fontSize: '16px',
        color: '#6a6e88',
      })
      .setOrigin(0.5);

    this.player = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 40, 40, 0x6cf0a0);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys({
      up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT',
      w: 'W', a: 'A', s: 'S', d: 'D',
    }) as typeof this.keys;

    // 전체화면은 브라우저/기기에 따라 거부될 수 있으므로 실패해도 게임이 멈추지 않게 한다.
    kb.on('keydown-F', () => {
      try {
        if (this.scale.isFullscreen) this.scale.stopFullscreen();
        else this.scale.startFullscreen();
      } catch {
        /* 전체화면 미지원 환경 */
      }
    });
  }

  update(_time: number, delta: number) {
    const k = this.keys;
    const dir = new Phaser.Math.Vector2(
      (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0),
      (k.down.isDown || k.s.isDown ? 1 : 0) - (k.up.isDown || k.w.isDown ? 1 : 0),
    ).normalize();

    const step = (this.speed * delta) / 1000;
    this.player.x = Phaser.Math.Clamp(this.player.x + dir.x * step, 20, GAME_WIDTH - 20);
    this.player.y = Phaser.Math.Clamp(this.player.y + dir.y * step, 20, GAME_HEIGHT - 20);
  }
}
