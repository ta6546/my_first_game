import Phaser from 'phaser';
import { type AttackDef, type EnemyDef, type EnemyStats } from '../enemy';
import type { GameScene } from './GameScene';
import { V } from './shared';

const BRUTE_SCALE = 1 / 3;

export interface Enemy {
  def: EnemyDef;
  st: EnemyStats;
  hp: number;
  s: Phaser.Physics.Arcade.Sprite;
  sword: Phaser.GameObjects.Image;
  face: number; // 1 오른쪽, -1 왼쪽
  state: 'chase' | 'windup' | 'recover';
  t: number; dur: number; restT: number;
  next: AttackDef; atk: AttackDef;
  ox: number; oy: number; dir: number; // 공격 범위의 중심과 방향 (예고 시작 때 고정)
  impactT: number; // 터지는 순간 범위를 잠깐 밝게 보여 주는 시간
}

/** 적: 쫓아오다 예고 → 범위 공격 → 잠깐 멈춤 */
export class Enemies {
  list: Enemy[] = [];
  private tele: Phaser.GameObjects.Graphics; // 바닥의 공격 범위

  constructor(private g: GameScene) {
    this.tele = g.add.graphics().setDepth(-500);
  }

  place(def: EnemyDef, x: number, y: number) {
    const g = this.g;
    const s = g.physics.add.sprite(x, y, 'brute').setScale(BRUTE_SCALE);
    s.body!.setSize(42, 18).setOffset(27, 76); // 발밑 판정 (그림 기준 픽셀)
    g.physics.add.collider(s, g.walls);
    for (const t of g.targets) g.physics.add.collider(s, t.s);
    const sword = g.add.image(x, y, 'greatsword').setScale(BRUTE_SCALE).setOrigin(0.5, 0.9);
    const e: Enemy = {
      def, st: { ...def.stats }, hp: def.stats.maxHp, s, sword, face: 1,
      state: 'chase', t: 0, dur: 0, restT: 1, next: Phaser.Utils.Array.GetRandom(def.attacks), atk: def.attacks[0],
      ox: 0, oy: 0, dir: 0, impactT: 0,
    };
    this.list.push(e);
    g.targets.push({ s, flashT: 0, r: 10, enemy: e });
  }

  update(dt: number) {
    this.tele.clear();
    for (const e of this.list) this.updateOne(e, dt);
  }

  private updateOne(e: Enemy, dt: number) {
    const g = this.g;
    const body = e.s.body as Phaser.Physics.Arcade.Body;
    const pb = g.player.body as Phaser.Physics.Arcade.Body;
    const dx = pb.center.x - body.center.x, dy = pb.center.y - body.center.y;
    const dist = Math.hypot(dx, dy);
    e.impactT -= dt;

    if (e.state === 'chase') {
      e.restT -= dt;
      const go = g.deadT <= 0 && dist > 14;
      body.setVelocity(go ? (dx / dist) * e.st.speed : 0, go ? (dy / dist) * e.st.speed : 0);
      if (Math.abs(dx) > 2) e.face = dx > 0 ? 1 : -1;
      if (g.deadT <= 0 && e.restT <= 0 && dist <= e.next.trigger) {
        // 예고 시작: 범위의 자리와 방향을 지금 정한다
        e.state = 'windup'; e.t = 0;
        e.atk = e.next;
        e.dur = Phaser.Math.FloatBetween(e.atk.windup[0], e.atk.windup[1]);
        e.ox = body.center.x; e.oy = body.center.y; e.dir = Math.atan2(dy, dx);
        body.setVelocity(0, 0);
      }
    } else if (e.state === 'windup') {
      e.t += dt;
      body.setVelocity(0, 0);
      this.drawArea(e.atk, e.ox, e.oy, e.dir, 1, 0xff3a3a, 0.16, 0.85);
      this.drawArea(e.atk, e.ox, e.oy, e.dir, e.t / e.dur, 0xff3a3a, 0.32, 0.5);
      if (e.t >= e.dur) {
        e.state = 'recover'; e.t = 0; e.impactT = 0.12;
        if (g.deadT <= 0 && inArea(e.atk, e.ox, e.oy, e.dir, pb.center.x, pb.center.y)) g.hurt(e.st.dmg, e.ox, e.oy);
      }
    } else {
      e.t += dt;
      body.setVelocity(0, 0);
      if (e.t >= e.def.recover) {
        e.state = 'chase'; e.restT = e.def.rest;
        e.next = Phaser.Utils.Array.GetRandom(e.def.attacks);
      }
    }
    if (e.impactT > 0) this.drawArea(e.atk, e.ox, e.oy, e.dir, 1, 0xffe0d0, 0.55, 0);

    // 모습: 예고 동안 대검을 머리 뒤로 들어 올렸다가, 터질 때 앞으로 내려친다
    const REST = 2.0, UP = -0.7, DOWN = 2.5;
    let rot = REST, lean = 0;
    if (e.state === 'windup') {
      const k = Phaser.Math.Easing.Cubic.Out(Math.min(1, e.t / (e.dur * 0.5)));
      rot = Phaser.Math.Linear(REST, UP, k); lean = -8 * k;
    } else if (e.state === 'recover') {
      const r = e.def.recover;
      rot = e.t < 0.07 ? Phaser.Math.Linear(UP, DOWN, e.t / 0.07) : e.t > r - 0.25 ? Phaser.Math.Linear(DOWN, REST, (e.t - (r - 0.25)) / 0.25) : DOWN;
      lean = e.t < 0.07 ? 6 : 6 * Math.max(0, 1 - (e.t - 0.07) / (r - 0.07));
    }
    e.s.setFlipX(e.face < 0).setAngle(lean * e.face).setDepth(body.bottom);
    e.sword.setPosition(e.s.x + 7 * e.face, e.s.y + 4).setRotation(rot * e.face).setFlipX(e.face < 0).setDepth(body.bottom + 0.5);
  }

  /** 공격 범위 그리기. k는 범위를 얼마나 채웠는지 (0~1): 원·부채꼴은 반지름, 직선은 길이가 자란다 */
  private drawArea(a: AttackDef, x: number, y: number, dir: number, k: number, col: number, fillA: number, lineA: number) {
    const g = this.tele, len = a.reach * Math.min(1, Math.max(0, k));
    if (len <= 0) return;
    g.fillStyle(col, fillA).lineStyle(1, col, lineA);
    if (a.shape === 'circle') {
      g.fillCircle(x, y, len);
      if (lineA) g.strokeCircle(x, y, len);
    } else if (a.shape === 'fan') {
      g.beginPath(); g.moveTo(x, y); g.arc(x, y, len, dir - a.arc!, dir + a.arc!, false); g.closePath();
      g.fillPath();
      if (lineA) g.strokePath();
    } else {
      const c = Math.cos(dir), s = Math.sin(dir), w = a.width! / 2;
      const pts = [V(-w * -s, -w * c), V(w * -s, w * c), V(len * c + w * -s, len * s + w * c), V(len * c - w * -s, len * s - w * c)]
        .map((p) => V(x + p.x, y + p.y));
      g.fillPoints(pts, true);
      if (lineA) g.strokePoints(pts, true);
    }
  }
}

/** 플레이어(발밑 가운데)가 범위 안에 있나. 발 크기만큼 조금 넉넉하게 본다 */
export function inArea(a: AttackDef, x: number, y: number, dir: number, px: number, py: number, pad = 4) {
  const dx = px - x, dy = py - y, d = Math.hypot(dx, dy);
  if (a.shape === 'circle') return d <= a.reach + pad;
  if (a.shape === 'fan') return d <= a.reach + pad && (d < pad || Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - dir)) <= a.arc!);
  const u = dx * Math.cos(dir) + dy * Math.sin(dir), v = -dx * Math.sin(dir) + dy * Math.cos(dir);
  return u >= -pad && u <= a.reach + pad && Math.abs(v) <= a.width! / 2 + pad;
}
