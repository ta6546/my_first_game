import Phaser from 'phaser';
import type { AltId } from './character';

// 자동 플레이 봇. 사람 대신 "입력"을 만들어 낸다.
// - random: 아무 키나 마구 누름 → 버그 찾기
// - novice: 적을 쏘기만 하고 피하지 않음 → 기본 난이도 측정
// - expert: 공격 직전에 무기 기술(패링/밀치기)이나 구르기로 대응 → 허점 찾기

export type BotKind = 'random' | 'novice' | 'expert';
export const BOT_NAMES: Record<BotKind, string> = { random: '막무가내', novice: '초보', expert: '고수' };

type V2 = Phaser.Math.Vector2;
const V = (x = 0, y = 0) => new Phaser.Math.Vector2(x, y);

export interface Input {
  mv: V2;
  aim: V2 | null; // null이면 조준을 바꾸지 않음
  attack: boolean;
  alt: boolean; // 우클릭 무기 기술
  roll: boolean;
}

/** 봇이 볼 수 있는 게임 상태 */
export interface View {
  px: number;
  py: number;
  enemies: { x: number; y: number; state: string; t: number; dir: V2; kind: 'imp' | 'brute' | 'boss'; move?: string }[];
  alt: AltId;
  altReady: boolean;
  melee: boolean;
  range: number;
  doorOpen: boolean;
  doorX: number;
  doorY: number;
}

export class Bot {
  private t = 0;
  private rnd: Input = { mv: V(), aim: V(1, 0), attack: false, alt: false, roll: false };
  private strafe = 1;
  private strafeT = 0;
  private check = { x: 0, y: 0, t: 0 };
  private unstuckT = 0;
  private unstuckDir = V();
  onStuck = () => {};

  constructor(readonly kind: BotKind) {}

  think(g: View, dt: number): Input {
    if (this.kind === 'random') return this.random(dt);

    const inp: Input = { mv: V(), aim: null, attack: false, alt: false, roll: false };
    const near = this.nearest(g);

    // 이동: 적과 적당한 거리를 유지하며 옆으로 돈다. 방이 비면 문으로 간다.
    if (near) {
      const to = V(near.x - g.px, near.y - g.py);
      const d = to.length();
      to.normalize();
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafe = Math.random() < 0.5 ? -1 : 1;
        this.strafeT = 1.5 + Math.random();
      }
      if (g.melee) {
        // 근접 무기: 붙어서 때린다
        if (d > g.range * 0.7) inp.mv.copy(to);
        inp.attack = d < g.range + 4;
      } else {
        // 총: 거리를 유지하며 옆으로 돌며 쏜다
        if (d > 100) inp.mv.copy(to);
        else if (d < 60) inp.mv.copy(to).negate();
        else inp.mv.set(-to.y * this.strafe, to.x * this.strafe);
        inp.attack = true;
      }
      inp.aim = to.clone();
      // 고수는 경직된 적을 먼저 노린다 (2배 피해)
      if (this.kind === 'expert') {
        const stunned = g.enemies.find((e) => e.state === 'stun' && Phaser.Math.Distance.Between(e.x, e.y, g.px, g.py) < 150);
        if (stunned) inp.aim = V(stunned.x - g.px, stunned.y - g.py).normalize();
      }
    } else if (g.doorOpen) {
      inp.mv.set(g.doorX - g.px, g.doorY - g.py).normalize();
    }

    if (this.kind === 'expert') this.defend(g, inp);
    this.unstick(g, inp, dt);
    return inp;
  }

  /** 공격이 닿기 직전이면 패링, 패링을 못 쓰면 옆으로 구르기 */
  private defend(g: View, inp: Input) {
    for (const e of g.enemies) {
      const dist = Phaser.Math.Distance.Between(e.x, e.y, g.px, g.py);
      let contactIn = Infinity;
      if (e.kind === 'imp' && (e.state === 'windup' || e.state === 'attack')) {
        const rel = V(g.px - e.x, g.py - e.y);
        const along = rel.dot(e.dir);
        const side = Math.abs(rel.x * e.dir.y - rel.y * e.dir.x);
        if (side < 10 && along > -5 && along < 60) contactIn = (e.state === 'windup' ? e.t : 0) + Math.max(0, dist - 11) / 240;
      } else if (e.kind === 'brute' && e.state === 'windup' && dist < 40) {
        contactIn = e.t;
      } else if (e.kind === 'boss' && (e.state === 'windup' || e.state === 'attack')) {
        if (e.move === 'slam' && e.state === 'windup' && dist < 56) contactIn = e.t;
        else if (e.move === 'charge') {
          const rel = V(g.px - e.x, g.py - e.y);
          const along = rel.dot(e.dir);
          const side = Math.abs(rel.x * e.dir.y - rel.y * e.dir.x);
          if (side < 18 && along > -5 && along < 140) contactIn = (e.state === 'windup' ? e.t : 0) + Math.max(0, dist - 16) / 260;
        } else if (e.move === 'ring') {
          // 충격파 반지름은 0.6초 동안 14 → 134로 커진다
          const r = e.state === 'windup' ? 14 : 14 + (1 - e.t / 0.6) * 120;
          if (dist > r - 7 && dist < 140) contactIn = (e.state === 'windup' ? e.t : 0) + (dist - r) / 200;
        }
      }
      if (contactIn > 0.12) continue;
      if (g.altReady && (g.alt === 'parry' || (g.alt === 'push' && dist < 30 && e.kind !== 'boss'))) inp.alt = true;
      else {
        inp.roll = true;
        inp.mv.set(-e.dir.y, e.dir.x);
      }
      return;
    }
  }

  /** 벽에 막혀 제자리걸음이면 잠깐 아무 방향으로 빠져나온다 */
  private unstick(g: View, inp: Input, dt: number) {
    if (this.unstuckT > 0) {
      this.unstuckT -= dt;
      inp.mv.copy(this.unstuckDir);
      return;
    }
    this.check.t += dt;
    if (this.check.t < 0.5) return;
    const moved = Phaser.Math.Distance.Between(g.px, g.py, this.check.x, this.check.y);
    if (inp.mv.lengthSq() > 0 && moved < 4) {
      this.unstuckT = 0.4;
      const a = Math.random() * Math.PI * 2;
      this.unstuckDir.set(Math.cos(a), Math.sin(a));
      this.onStuck();
    }
    this.check = { x: g.px, y: g.py, t: 0 };
  }

  private random(dt: number): Input {
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.15 + Math.random() * 0.35;
      const a = Math.random() * Math.PI * 2;
      this.rnd = {
        mv: Math.random() < 0.15 ? V() : V(Math.cos(a), Math.sin(a)),
        aim: V(Math.cos(a * 1.7), Math.sin(a * 1.7)),
        attack: Math.random() < 0.4,
        alt: Math.random() < 0.08,
        roll: Math.random() < 0.08,
      };
      return this.rnd;
    }
    return { ...this.rnd, alt: false, roll: false };
  }

  private nearest(g: View) {
    let best: View['enemies'][number] | null = null, bd = Infinity;
    for (const e of g.enemies) {
      const d = Phaser.Math.Distance.Between(e.x, e.y, g.px, g.py);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
}
