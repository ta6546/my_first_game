import Phaser from 'phaser';
import { calcStats, HANDS } from '../character';
import { hud, type InvCell } from '../hud';
import { BAG_LIMIT, BAG_NAMES, BAG_TABS, type BagTab, type EquipSlot, ITEMS, SLOT_NAMES } from '../items';
import type { GameScene } from './GameScene';
import { hasBatchim, HERO_SCALE, SMALL_TEXT, T } from './shared';

/** 바닥에 놓인 아이템 */
interface Ground {
  id: string;
  s: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
}

const SLOTS: EquipSlot[] = ['right', 'left'];
type Loadout = Record<EquipSlot, string | null>;

/** 줍기와 인벤토리 화면 (Tab): 신체 상태 · 장비창 · 가방(장비, 소모, 기타 갈래마다 한도) */
export class Inventory {
  bag: Record<BagTab, string[]> = { equip: [], use: [], etc: [] };
  equip: Loadout = { right: null, left: null };
  ground: Ground[] = [];
  private tab = 0; // 지금 보는 가방 갈래
  private sel = 0; // 고른 칸: 장비창 칸이 먼저, 그다음 가방 칸
  private icons: Record<string, string> = {};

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

  /** 가방에 넣는다. 그 갈래가 가득 차면 넣지 못한다 */
  private add(id: string) {
    const t = ITEMS[id].bag;
    if (this.bag[t].length >= BAG_LIMIT[t]) return false;
    this.bag[t].push(id);
    return true;
  }

  private full(id: string) {
    hud.toast(`가방(${BAG_NAMES[ITEMS[id].bag]})이 가득 찼다`);
  }

  pickUp() {
    const gr = this.nearestGround();
    if (!gr) return;
    if (!this.add(gr.id)) { this.full(gr.id); return; } // 바닥에 그대로 남는다
    this.ground = this.ground.filter((x) => x !== gr);
    gr.s.destroy(); gr.label.destroy();
    const name = ITEMS[gr.id].name;
    hud.toast(`${name}${hasBatchim(name) ? '을' : '를'} 주웠다 · Tab 인벤토리`);
  }

  // ───────────── 인벤토리 화면 ─────────────
  private get curTab() { return BAG_TABS[this.tab]; }
  private get cellCount() { return SLOTS.length + BAG_LIMIT[this.curTab]; }

  /** 아이템 그림 (게임 그림을 그대로 쓴다) */
  private icon(texture: string) {
    return (this.icons[texture] ??= this.g.textures.getBase64(texture));
  }

  private cell(id: string | null | undefined): InvCell {
    return id ? { name: ITEMS[id].name, icon: this.icon(ITEMS[id].texture) } : {};
  }

  private render() {
    hud.showInv({
      body: this.icon('player'),
      slots: SLOTS.map((k) => ({ head: SLOT_NAMES[k], cell: this.cell(this.equip[k]) })),
      tabs: BAG_TABS.map((t) => ({ name: BAG_NAMES[t], used: this.bag[t].length, max: BAG_LIMIT[t] })),
      tab: this.tab,
      bag: Array.from({ length: BAG_LIMIT[this.curTab] }, (_, i) => this.cell(this.bag[this.curTab][i])),
      sel: this.sel,
    }, {
      pick: (i) => { this.sel = i; this.use(); },
      hover: (i) => this.select(i),
      tab: (t) => this.setTab(t),
    });
    this.showCompare();
  }

  /** 칸을 고른다 (다시 그리지 않고 표시와 비교만 바꾼다) */
  select(i: number) {
    this.sel = i;
    hud.selInv(i);
    this.showCompare();
  }

  /** Tab: 열면 게임이 멈춘다 */
  toggle() {
    if (!hud.started || this.g.deadT > 0) return;
    if (hud.invOpen) {
      hud.hideInv();
      this.g.physics.resume();
      this.g.clearWants(); // 열려 있는 동안 누른 키는 버린다
    } else {
      this.tab = 0; this.sel = 0;
      this.g.physics.pause();
      this.render();
    }
  }

  /** W/S: 칸 고르기 */
  move(d: number) {
    this.select((this.sel + d + this.cellCount) % this.cellCount);
  }

  /** A/D 또는 갈래를 눌러 가방 갈래 바꾸기 */
  setTab(t: number) {
    this.tab = (t + BAG_TABS.length) % BAG_TABS.length;
    this.sel = Math.min(this.sel, this.cellCount - 1);
    this.render();
  }

  switchTab(d: number) {
    this.setTab(this.tab + d);
  }

  /** 고른 칸을 쓴다: 장비 칸이면 벗어서 가방에, 가방의 장비면 장착 (원래 든 것은 그 자리로) */
  use() {
    const ns = SLOTS.length;
    if (this.sel < ns) {
      const k = SLOTS[this.sel], id = this.equip[k];
      if (!id) return;
      if (!this.add(id)) { this.full(id); return; }
      this.equip[k] = null;
    } else {
      const list = this.bag[this.curTab], i = this.sel - ns, id = list[i];
      const k = id && ITEMS[id].slot;
      if (!id || !k) return;
      const old = this.equip[k];
      this.equip[k] = id;
      if (old) list[i] = old; else list.splice(i, 1);
      this.sel = SLOTS.indexOf(k);
    }
    this.g.onEquipChange();
    this.render();
  }

  // ───────────── 바꿨을 때 달라지는 능력치 ─────────────
  /** 고른 칸을 쓰면 장비가 어떻게 바뀌나. 쓸 수 없으면 null */
  private preview(): { title: string; after: Loadout } | null {
    const ns = SLOTS.length;
    if (this.sel < ns) {
      const k = SLOTS[this.sel], id = this.equip[k];
      return id ? { title: `${ITEMS[id].name} 벗기`, after: { ...this.equip, [k]: null } } : null;
    }
    const id = this.bag[this.curTab][this.sel - ns], k = id && ITEMS[id].slot;
    return id && k ? { title: `${ITEMS[id].name} 장착`, after: { ...this.equip, [k]: id } } : null;
  }

  private showCompare() {
    const p = this.preview();
    if (!p) { hud.setCompare('', []); return; }
    const a = statLines(this.equip), b = statLines(p.after);
    const lines = a.flatMap((x, i) => {
      const y = b[i];
      if (x.txt === y.txt) return [];
      return [{ label: x.label, from: x.txt, to: y.txt, up: y.v > x.v === x.higher }];
    });
    hud.setCompare(p.title, lines);
  }
}

/** 장비창 상태에 따른 능력치 (비교용). higher: 클수록 좋은가 */
function statLines(eq: Loadout) {
  const hand = (eq.right && ITEMS[eq.right].hand) || HANDS.fist;
  const cs = calcStats(hand);
  const gd = eq.left ? ITEMS[eq.left].guard : undefined;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return [
    { label: '공격력', v: cs.dmg, txt: `${cs.dmg}`, higher: true },
    { label: '공격 간격', v: cs.atkCd, txt: `${cs.atkCd}초`, higher: false },
    { label: '사거리', v: cs.range, txt: `${(cs.range / T).toFixed(1)}칸`, higher: true },
    { label: '막기 감소', v: gd?.reduce ?? 0, txt: gd ? pct(gd.reduce) : '없음', higher: true },
    { label: '완전 막기', v: gd?.perfect ?? 0, txt: gd ? pct(gd.perfect) : '없음', higher: true },
    { label: '막는 중 이동', v: gd?.slow ?? 0, txt: gd ? pct(gd.slow) : '없음', higher: true },
  ];
}
