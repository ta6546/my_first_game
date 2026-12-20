import Phaser from 'phaser';
import { calcStats, type SkillSlot, SKILLS, type Swing } from '../character';
import { takenDamage } from '../enemy';
import type { GameScene } from './GameScene';
import { HERO_SCALE, OY, T, type Target, type V2 } from './shared';

const SWING_TIME = 0.13; // 검을 한 번 휘두르는 동작 시간

/** 날아가는 검기 */
interface Wave {
  s: Phaser.GameObjects.Image;
  dir: V2;
  dist: number;
  reach: number;
  speed: number;
  dmg: number;
  hit: Set<Target>;
}

/** 공격(맨손 주먹, 검 연속 베기), 기술, 손에 든 검과 방패의 모습 */
export class Combat {
  // 검 연속 베기
  private comboStep = 0; private comboT = 0; private comboLimit = 0;
  private swing: Swing | null = null; private swingT = 0; private swingAng = 0;
  // 기술
  private skillCd: Record<string, number> = {};
  private waves: Wave[] = [];
  private heldSword: Phaser.GameObjects.Image;
  private heldShield: Phaser.GameObjects.Image;

  constructor(private g: GameScene) {
    this.heldSword = g.add.image(0, 0, 'sword').setScale(HERO_SCALE).setOrigin(0.5, 0.88).setVisible(false);
    this.heldShield = g.add.image(0, 0, 'shield').setScale(HERO_SCALE).setVisible(false);
  }

  /** 장비가 바뀌면 연속 베기를 처음부터 */
  reset() {
    this.comboStep = 0; this.swing = null;
  }

  attack() {
    const g = this.g, h = g.hand;
    const sw = h.combo ? h.combo[this.comboStep] : null;
    g.cs = calcStats(h, g.fatigue.mods());
    const range = g.cs.range * (sw?.range ?? 1), dmg = g.cs.dmg * (sw?.dmg ?? 1);
    g.attackCd = g.cs.atkCd * (sw?.cd ?? 1);
    g.fatigue.addPunch();
    const ang = g.aim.angle();
    const slash = g.add.image(g.player.x, g.player.y, 'slash').setOrigin(4 / 34, 0.5).setRotation(ang)
      .setScale(range / 28).setFlipY(!!sw && sw.to < sw.from).setDepth(g.player.y + 20);
    g.tweens.add({ targets: slash, alpha: 0, duration: 130, onComplete: () => slash.destroy() });
    if (sw && h.combo) {
      this.swing = sw; this.swingT = 0; this.swingAng = ang;
      this.comboStep = (this.comboStep + 1) % h.combo.length;
      this.comboT = 0; this.comboLimit = g.attackCd + (h.comboWindow ?? 0);
    }
    for (const d of g.targets) {
      const v = new Phaser.Math.Vector2(d.s.x - g.player.x, d.s.y - g.player.y);
      if (v.length() <= range + d.r && Math.abs(Phaser.Math.Angle.Wrap(v.angle() - ang)) <= g.cs.arc) {
        this.hitTarget(d, dmg);
      }
    }
  }

  /** 맞으면 하얗게 번쩍. 피해는 안에서만 계산한다 (숫자는 띄우지 않음). 허수아비와 시험용 적은 쓰러지지 않는다 */
  private hitTarget(d: Target, dmg: number) {
    d.flashT = 0.1;
    if (d.enemy) d.enemy.hp -= takenDamage(dmg, d.enemy.st.def);
  }

  useSkill(slot: SkillSlot) {
    const g = this.g;
    const id = g.hand.skills[slot];
    if (!id || (this.skillCd[id] ?? 0) > 0) return;
    const sk = SKILLS[id];
    this.skillCd[id] = sk.cd;
    const ang = g.aim.angle();
    const s = g.add.image(g.player.x + g.aim.x * 8, g.player.y + g.aim.y * 8, 'slash')
      .setRotation(ang).setScale(0.8).setTint(0xb8e0ff).setDepth(g.player.y + 20);
    this.waves.push({ s, dir: g.aim.clone(), dist: 0, reach: sk.reach, speed: sk.speed, dmg: sk.dmg, hit: new Set() });
  }

  update(dt: number) {
    this.updateCombo(dt);
    this.updateWaves(dt);
    this.drawHeldSword();
    this.drawHeldShield();
  }

  /** 다음 베기를 너무 늦게 누르면 처음 동작으로 돌아간다 */
  private updateCombo(dt: number) {
    this.comboT += dt;
    if (this.comboT > this.comboLimit) this.comboStep = 0;
    if (this.swing) {
      this.swingT += dt;
      if (this.swingT > SWING_TIME + 0.08) this.swing = null;
    }
  }

  /** 검기: 앞으로 날아가며 닿는 것마다 한 번씩 맞히고, 벽이나 사거리 끝에서 사라진다 */
  private updateWaves(dt: number) {
    for (const k of Object.keys(this.skillCd)) this.skillCd[k] -= dt;
    this.waves = this.waves.filter((w) => {
      const step = w.speed * dt;
      w.s.x += w.dir.x * step; w.s.y += w.dir.y * step; w.dist += step;
      w.s.setDepth(w.s.y + 20).setAlpha(Math.min(1, (w.reach - w.dist) / 24));
      for (const d of this.g.targets) {
        if (w.hit.has(d)) continue;
        if (Phaser.Math.Distance.Between(w.s.x, w.s.y, d.s.x, d.s.y) <= 8 + d.r) { w.hit.add(d); this.hitTarget(d, w.dmg); }
      }
      const c = Math.floor(w.s.x / T), r = Math.floor((w.s.y - OY) / T);
      if (w.dist >= w.reach || this.g.grid[r]?.[c] !== 0) { w.s.destroy(); return false; }
      return true;
    });
  }

  /** 손에 든 검: 평소엔 아래 앞으로 들고, 벨 때는 조준 방향을 중심으로 휘두른다 */
  private drawHeldSword() {
    const g = this.g, pl = g.player;
    const on = g.hand.id === 'sword' && g.rollT <= 0 && g.deadT <= 0;
    this.heldSword.setVisible(on);
    if (!on) return;
    const f = pl.flipX ? -1 : 1;
    let x: number, y: number, ang: number;
    if (this.swing) {
      const k = Phaser.Math.Easing.Cubic.Out(Math.min(1, this.swingT / SWING_TIME));
      ang = this.swingAng + Phaser.Math.Linear(this.swing.from, this.swing.to, k);
      x = pl.x + Math.cos(this.swingAng) * 3; y = pl.y + 2 + Math.sin(this.swingAng) * 3;
    } else {
      ang = f > 0 ? 0.6 : Math.PI - 0.6; // 칼끝이 아래 앞을 향함
      x = pl.x + 4.8 * f; y = pl.y + 3.8;
    }
    this.heldSword.setPosition(x, y).setRotation(ang + Math.PI / 2)
      .setDepth(pl.depth + (Math.sin(ang) < -0.3 ? -0.5 : 0.5));
  }

  /** 왼손 방패: 평소엔 몸 옆, 막는 동안은 조준 방향 앞으로 든다 */
  private drawHeldShield() {
    const g = this.g, pl = g.player;
    const on = !!g.inv.equip.left && g.rollT <= 0 && g.deadT <= 0;
    this.heldShield.setVisible(on);
    if (!on) return;
    const f = pl.flipX ? -1 : 1;
    if (g.blocking) {
      this.heldShield.setPosition(pl.x + g.aim.x * 6, pl.y + 2 + g.aim.y * 5)
        .setDepth(pl.depth + (g.aim.y < -0.3 ? -0.5 : 0.6));
    } else {
      this.heldShield.setPosition(pl.x - 4.5 * f, pl.y + 3).setDepth(pl.depth - 0.5);
    }
  }
}
