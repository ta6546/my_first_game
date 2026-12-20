import Phaser from 'phaser';
import { hud, type InvRow } from '../hud';
import { type EquipSlot, ITEMS, SLOT_NAMES } from '../items';
import type { GameScene } from './GameScene';
import { hasBatchim, HERO_SCALE, SMALL_TEXT } from './shared';

/** 바닥에 놓인 아이템 */
interface Ground {
  id: string;
  s: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
}

const SLOTS: EquipSlot[] = ['right', 'left'];

/** 줍기와 인벤토리: 가방(주운 것)과 장비창(오른손, 왼손) */
export class Inventory {
  bag: string[] = [];
  equip: Record<EquipSlot, string | null> = { right: null, left: null };
  ground: Ground[] = [];
  private sel = 0;

  constructor(private g: GameScene) {}

  /** 바닥에 아이템을 놓는다 */
  place(id: string, x: number, y: number) {
    const s = this.g.add.image(x, y, ITEMS[id].texture).setScale(HERO_SCALE).setAngle(60).setDepth(y - 4);
    const label = this.g.add.text(x, y - 10, 'F 줍기', { ...SMALL_TEXT, fontSize: '5px', color: '#e8c45a' })
      .setOrigin(0.5).setDepth(7000).setResolution(8).setVisible(false);
    this.ground.push({ id, s, label });
  }

  private nearestGround() {
    const pb = this.g.player.body as Phaser.Physics.Arcade.Body;
    let best: Ground | null = null, bd = 16;
    for (const gr of this.ground) {
      const d = Phaser.Math.Distance.Between(gr.s.x, gr.s.y, pb.center.x, pb.center.y);
      if (d < bd) { bd = d; best = gr; }
    }
    return best;
  }

  /** 가까이 가면 "F 줍기"가 뜬다 */
  update() {
    const near = this.g.deadT <= 0 ? this.nearestGround() : null;
    for (const gr of this.ground) gr.label.setVisible(gr === near);
  }

  pickUp() {
    const gr = this.nearestGround();
    if (!gr) return;
    this.ground = this.ground.filter((x) => x !== gr);
    gr.s.destroy(); gr.label.destroy();
    this.bag.push(gr.id);
    const name = ITEMS[gr.id].name;
    hud.toast(`${name}${hasBatchim(name) ? '을' : '를'} 주웠다 · Tab 인벤토리`);
  }

  private rows(): InvRow[] {
    const rows: InvRow[] = SLOTS.map((k) => ({ head: SLOT_NAMES[k], name: this.equip[k] ? ITEMS[this.equip[k]!].name : '비어 있음' }));
    if (this.bag.length) for (const id of this.bag) rows.push({ head: '가방', name: ITEMS[id].name });
    else rows.push({ head: '가방', name: '비어 있음', empty: true });
    return rows;
  }

  private render() {
    hud.showInv(this.rows(), this.sel, (i) => { this.sel = i; this.use(); });
  }

  /** Tab: 열면 게임이 멈춘다 */
  toggle() {
    if (!hud.started || this.g.deadT > 0) return;
    if (hud.invOpen) {
      hud.hideInv();
      this.g.physics.resume();
      this.g.clearWants(); // 열려 있는 동안 누른 키는 버린다
    } else {
      this.sel = 0;
      this.g.physics.pause();
      this.render();
    }
  }

  move(d: number) {
    const n = SLOTS.length + this.bag.length;
    this.sel = (this.sel + d + n) % n;
    this.render();
  }

  /** 고른 줄을 쓴다: 장비 칸이면 벗어서 가방에, 가방 아이템이면 장착 (원래 든 것은 가방으로) */
  use() {
    const ns = SLOTS.length;
    if (this.sel < ns) {
      const k = SLOTS[this.sel];
      if (this.equip[k]) { this.bag.push(this.equip[k]!); this.equip[k] = null; }
    } else {
      const id = this.bag[this.sel - ns];
      if (!id) return;
      this.wear(id);
      this.sel = SLOTS.indexOf(ITEMS[id].slot);
    }
    this.g.onEquipChange();
    this.render();
  }

  /** 가방의 아이템을 장착한다 (원래 든 것은 가방으로) */
  private wear(id: string) {
    const k = ITEMS[id].slot;
    this.bag.splice(this.bag.indexOf(id), 1);
    if (this.equip[k]) this.bag.push(this.equip[k]!);
    this.equip[k] = id;
  }
}
