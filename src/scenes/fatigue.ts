import Phaser from 'phaser';
import { drainLoad, FATIGUE, fatigueMods, fatiguePenalty } from '../character';
import type { GameScene } from './GameScene';
import { SMALL_TEXT } from './shared';

/** 팔 피로: 부담(load)이 쌓이고, 쉰 시간(restT)에 따라 빠진다 */
export class Fatigue {
  load = 0;
  private restT = 0;
  private shown = false;
  private text?: Phaser.GameObjects.Text;

  constructor(private g: GameScene) {}

  /** 지금 부담에 따른 능력치 변화 */
  mods() {
    return fatigueMods(this.load);
  }

  /** 한 번 휘두를 때마다 부담이 쌓이고 쉰 시간은 처음부터 */
  addPunch() {
    this.load = Math.min(FATIGUE.max, this.load + FATIGUE.perPunch);
    this.restT = 0;
  }

  update(dt: number) {
    this.restT += dt;
    this.load = drainLoad(this.load, this.restT, dt);
    if (!this.shown && this.load >= FATIGUE.start) {
      this.shown = true;
      this.popTired();
    } else if (this.shown && this.load < FATIGUE.start) this.shown = false;
    if (this.text?.active) this.text.setX(this.g.player.x);
  }

  /** 머리 위 부담 막대: 지치기 조금 전부터 흐리게 보이고, 지치면 진해진다 (주황 → 빨강) */
  drawBar(fx: Phaser.GameObjects.Graphics) {
    if (this.load < FATIGUE.showAt) return;
    const pl = this.g.player;
    const w = 14, h = 2, x = Math.round(pl.x - w / 2), y = Math.round(pl.y - 15);
    const p = fatiguePenalty(this.load) / FATIGUE.maxPenalty;
    const tired = this.load >= FATIGUE.start;
    const a = tired ? 1 : 0.45;
    const col = tired ? Phaser.Display.Color.GetColor(255, Math.round(170 - 110 * p), 64) : 0xd8d4e8;
    fx.fillStyle(0x000000, 0.55 * a).fillRect(x - 1, y - 1, w + 2, h + 2);
    fx.fillStyle(col, a).fillRect(x, y, Math.max(1, Math.round((w * this.load) / FATIGUE.max)), h);
    // 피로가 시작되는 지점 표시
    fx.fillStyle(0xffffff, 0.8 * a).fillRect(x + Math.round((w * FATIGUE.start) / FATIGUE.max), y - 1, 1, h + 2);
  }

  /** 지치기 시작하면 머리 위에 "지침!"이 잠깐 뜬다 */
  private popTired() {
    const g = this.g;
    this.text?.destroy();
    const t = (this.text = g.add.text(g.player.x, g.player.y - 19, '지침!', { ...SMALL_TEXT, fontSize: '6px', color: '#ffb060' })
      .setOrigin(0.5).setDepth(7000).setResolution(8));
    g.tweens.add({ targets: t, y: t.y - 6, alpha: { from: 1, to: 0 }, delay: 400, duration: 500, onComplete: () => t.destroy() });
  }
}
