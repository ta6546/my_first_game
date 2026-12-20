import Phaser from 'phaser';
import { makeArt } from '../art';
import { calcStats, CHARACTER, drainLoad, FATIGUE, fatigueMods, fatiguePenalty, type Hand, HANDS, type SkillSlot, SKILLS, type Stats, type Swing } from '../character';
import { type AttackDef, type EnemyDef, type EnemyStats, ENEMIES, takenDamage } from '../enemy';
import { hud, type InvRow } from '../hud';
import { type EquipSlot, type Guard, ITEMS, SLOT_NAMES } from '../items';

// 지금은 시험장: 거점 한 곳, 허수아비와 시험용 대검 괴물, 바닥의 검과 나무 방패. 탑 입구는 막혀 있다.

const T = 16; // 타일 크기 (월드 단위. 화면 도트로는 48px)
const COLS = 40, ROWS = 22;
const OY = 4;
const DOOR = [19, 20]; // 위쪽 벽의 탑 입구 (열)
const DOOR_X = 20 * T;
const HUB = { c0: 9, c1: 30, r1: 12 }; // 거점은 이 범위만 바닥

// 보이는 범위 1280x720 기준: 캔버스 1920x1080을 4.5배 확대 → 가로 약 27칸, 세로 15칸
const ZOOM = 4.5;
const HERO_SCALE = 1 / 3; // 64px 그림을 월드 단위로 줄이는 비율

type V2 = Phaser.Math.Vector2;
const V = (x = 0, y = 0) => new Phaser.Math.Vector2(x, y);

// ───────────── 수치 (몸과 손의 능력치는 character.ts) ─────────────
const P = {
  rollTime: 0.28, rollSpeed: 200, // 구르기: 무적 없음. 순간적으로 약 3.5칸
  deadTime: 1.5, // 쓰러져 있는 시간. 그 뒤 제자리 부활
};
const BRUTE_SCALE = 1 / 3;
const SWING_TIME = 0.13; // 검을 한 번 휘두르는 동작 시간

/** 바닥에 놓인 아이템 */
interface Ground {
  id: string;
  s: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
}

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

/** 주먹에 맞는 것 (허수아비, 적) */
interface Target {
  s: Phaser.Physics.Arcade.Sprite;
  flashT: number;
  r: number; // 맞는 크기 (주먹 사거리에 더한다)
  enemy?: Enemy;
}

interface Enemy {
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

export class GameScene extends Phaser.Scene {
  private hand: Hand = HANDS.fist;
  private cs!: Stats;
  private hp = 6;
  private player!: Phaser.Physics.Arcade.Sprite;
  private targets: Target[] = [];
  private enemies: Enemy[] = [];
  private tele!: Phaser.GameObjects.Graphics; // 바닥의 공격 범위
  private deadT = 0;
  // 인벤토리: 가방(주운 것)과 장비창(오른손, 왼손)
  private bag: string[] = [];
  private equip: Record<EquipSlot, string | null> = { right: null, left: null };
  private guard: Guard | null = null; // 왼손 방패의 막기 성능
  private blocking = false;
  private heldShield!: Phaser.GameObjects.Image;
  private invSel = 0;
  private ground: Ground[] = [];
  private heldSword!: Phaser.GameObjects.Image;
  // 검 연속 베기
  private comboStep = 0; private comboT = 0; private comboLimit = 0;
  private swing: Swing | null = null; private swingT = 0; private swingAng = 0;
  // 기술
  private skillCd: Record<string, number> = {};
  private waves: Wave[] = [];
  private grid: number[][] = [];
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private fx!: Phaser.GameObjects.Graphics;

  // 플레이어 상태
  private aim = V(0, -1);
  private attackCd = 0;
  private rollT = 0; private rollCd = 0; private rollDir = V();
  private ghostT = 0;
  // 팔 피로: 부담(load)이 쌓이고, 쉰 시간(restT)에 따라 빠진다
  private armLoad = 0;
  private restT = 0;
  private tiredShown = false;
  private tiredText?: Phaser.GameObjects.Text;

  // 입력
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private wantAttack = false; private wantRoll = false; private wantInteract = false;
  private wantSkill: SkillSlot | null = null;
  private usingMouse = false;

  constructor() {
    super('Game');
  }

  preload() {
    if (!this.textures.exists('player')) makeArt(this);
  }

  create() {
    this.cs = calcStats(this.hand);
    this.hp = this.cs.maxHp;
    this.buildRoom();
    this.fx = this.add.graphics().setDepth(5500);
    this.tele = this.add.graphics().setDepth(-500);

    this.player = this.physics.add.sprite(DOOR_X, OY + 10 * T, 'player');
    // 그림은 64px, 판정은 발밑 30x30 (그림 기준 픽셀). 월드에서는 1/3 크기
    this.player.setScale(HERO_SCALE).body!.setSize(30, 30).setOffset(17, 32);
    this.physics.add.collider(this.player, this.walls);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.applyView();
    this.placeDummy(27 * T, OY + 7 * T);
    this.placeEnemy(ENEMIES.greatsword, 14 * T, OY + 5 * T);
    this.placeItem('sword', 23 * T, OY + 10 * T);
    this.placeItem('woodShield', 25 * T, OY + 11 * T);
    this.heldSword = this.add.image(0, 0, 'sword').setScale(HERO_SCALE).setOrigin(0.5, 0.88).setVisible(false);
    this.heldShield = this.add.image(0, 0, 'shield').setScale(HERO_SCALE).setVisible(false);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,K,SPACE,T') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-J', () => (this.wantAttack = true));
    kb.on('keydown-SPACE', () => (this.wantRoll = true));
    kb.on('keydown-Q', () => (this.wantSkill = 'q'));
    // 인벤토리: Tab으로 열고 닫는다. 열려 있으면 W/S로 고르고 F/Enter로 장착·벗기
    kb.addCapture('TAB');
    kb.on('keydown-TAB', () => this.toggleInv());
    kb.on('keydown-F', () => (hud.invOpen ? this.invUse() : (this.wantInteract = true)));
    kb.on('keydown-ENTER', () => hud.invOpen && this.invUse());
    for (const k of ['W', 'UP']) kb.on(`keydown-${k}`, () => hud.invOpen && this.invMove(-1));
    for (const k of ['S', 'DOWN']) kb.on(`keydown-${k}`, () => hud.invOpen && this.invMove(1));
    kb.on('keydown-T', () => {
      hud.setAuto(!hud.auto);
      hud.toast(`자동 조준 ${hud.auto ? '켜짐' : '꺼짐'}`);
    });

    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) this.usingMouse = true;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.leftButtonDown() && !hud.invOpen) this.wantAttack = true;
    });

    hud.setHp(this.hp, this.cs.maxHp);
    hud.setChar(`${CHARACTER.label} · ${this.hand.name}`);
    (window as unknown as { scene: GameScene }).scene = this;
  }

  /** 카메라 배율과 경계를 정한다. 방이 화면보다 작으면 가운데에 둔다 */
  private applyView() {
    const vw = this.scale.width / ZOOM, vh = this.scale.height / ZOOM;
    const b = { x: (HUB.c0 - 1) * T, y: 0, w: (HUB.c1 - HUB.c0 + 3) * T, h: OY + (HUB.r1 + 2) * T };
    if (b.w < vw) { b.x -= (vw - b.w) / 2; b.w = vw; }
    if (b.h < vh) { b.y -= (vh - b.h) / 2; b.h = vh; }
    this.cameras.main.setZoom(ZOOM).setBounds(b.x, b.y, b.w, b.h);
  }

  // ───────────── 방 만들기 ─────────────
  private buildRoom() {
    const grid: number[][] = Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => (r === 0 || r > HUB.r1 || c < HUB.c0 || c > HUB.c1 ? 1 : 0)),
    );
    this.grid = grid;
    this.walls = this.physics.add.staticGroup();
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const x = c * T + T / 2, y = OY + r * T + T / 2;
        const edge = grid[r][c] && [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dr, dc]) => grid[r + dr]?.[c + dc] === 0);
        if (r === 0 && DOOR.includes(c)) {
          // 탑 입구: 지금은 막혀 있다
          this.walls.add(this.add.image(x, y, 'door_closed').setDepth(y + 8));
        } else if (grid[r][c]) {
          // 바깥쪽 벽은 그리지 않는다 (가장자리만)
          if (edge) this.walls.add(this.add.image(x, y, 'wall').setDepth(y + 8));
        } else {
          const v = Math.random();
          this.add.image(x, y, v < 0.04 ? 'floor2' : v < 0.15 ? 'floor1' : 'floor0').setDepth(-1000);
        }
      }
    this.walls.refresh();
  }

  private placeDummy(x: number, y: number) {
    const s = this.physics.add.sprite(x, y, 'dummy').setImmovable(true);
    s.body!.setSize(8, 4).setOffset(2, 12);
    s.setDepth(s.y);
    this.physics.add.collider(this.player, s);
    this.targets.push({ s, flashT: 0, r: 4 });
  }

  private placeEnemy(def: EnemyDef, x: number, y: number) {
    const s = this.physics.add.sprite(x, y, 'brute').setScale(BRUTE_SCALE);
    s.body!.setSize(42, 18).setOffset(27, 76); // 발밑 판정 (그림 기준 픽셀)
    this.physics.add.collider(s, this.walls);
    for (const t of this.targets) this.physics.add.collider(s, t.s);
    const sword = this.add.image(x, y, 'greatsword').setScale(BRUTE_SCALE).setOrigin(0.5, 0.9);
    const e: Enemy = {
      def, st: { ...def.stats }, hp: def.stats.maxHp, s, sword, face: 1,
      state: 'chase', t: 0, dur: 0, restT: 1, next: Phaser.Utils.Array.GetRandom(def.attacks), atk: def.attacks[0],
      ox: 0, oy: 0, dir: 0, impactT: 0,
    };
    this.enemies.push(e);
    this.targets.push({ s, flashT: 0, r: 10, enemy: e });
  }

  // ───────────── 매 프레임 ─────────────
  update(_time: number, delta: number) {
    if (!hud.started || hud.invOpen) return;
    const dt = Math.min(delta / 1000, 0.05);
    this.fx.clear();
    this.tele.clear();
    this.updateFatigue(dt);
    if (this.deadT > 0) this.updateDead(dt);
    else this.updatePlayer(dt, this.humanInput());
    this.updateCombo(dt);
    this.updateWaves(dt);
    this.updateGround();
    this.drawHeldSword(dt);
    this.drawHeldShield();
    for (const e of this.enemies) this.updateEnemy(e, dt);
    for (const d of this.targets) {
      d.flashT -= dt;
      d.s.setTintMode(d.flashT > 0 ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
      if (d.flashT > 0) d.s.setTint(0xffffff); else d.s.clearTint();
    }
    this.player.setDepth(this.player.body!.bottom); // 발 위치로 앞뒤를 정한다
    if (this.tiredText?.active) this.tiredText.setX(this.player.x);
    this.wantAttack = this.wantRoll = this.wantInteract = false;
    this.wantSkill = null;
  }

  private humanInput() {
    const k = this.keys;
    const mv = V(
      (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0),
      (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0),
    ).normalize();
    // 조준: 자동 조준(가장 가까운 허수아비) > 마우스 > 이동 방향. 공격은 항상 직접.
    let aim: V2 | null = null;
    const near = this.nearestTarget();
    if (hud.auto && near) aim = V(near.s.x - this.player.x, near.s.y - this.player.y);
    else if (this.usingMouse) {
      const p = this.input.activePointer;
      const d = V(p.worldX - this.player.x, p.worldY - this.player.y);
      if (d.lengthSq() > 4) aim = d; // 커서가 몸에 너무 가까우면 조준이 떨리지 않게 무시
    } else if (mv.lengthSq() > 0 && !this.blocking) aim = mv.clone(); // 키보드로 막는 중에는 방향을 고정 (뒷걸음질해도 방패가 앞을 본다)
    return { mv, aim, attack: this.wantAttack, roll: this.wantRoll, skill: this.wantSkill, interact: this.wantInteract };
  }

  private updatePlayer(dt: number, inp: { mv: V2; aim: V2 | null; attack: boolean; roll: boolean; skill: SkillSlot | null; interact: boolean }) {
    const mv = inp.mv;
    if (inp.aim && inp.aim.lengthSq() > 1e-6) this.aim.copy(inp.aim).normalize();
    this.attackCd -= dt; this.rollCd -= dt;

    if (inp.roll && this.rollCd <= 0 && this.rollT <= 0) {
      this.rollT = P.rollTime;
      this.rollCd = this.cs.rollCd;
      this.rollDir.copy(mv.lengthSq() > 0 ? mv : this.aim).normalize();
      this.puff(this.player.x, this.player.y + 6);
    }
    // 막기: 왼손에 방패가 있으면 우클릭/K를 누르고 있는 동안. 막는 중에는 공격과 기술을 못 쓴다
    this.blocking = !!this.guard && this.rollT <= 0 && (this.keys.K.isDown || (this.usingMouse && this.input.activePointer.rightButtonDown()));
    if (!this.blocking && inp.attack && this.attackCd <= 0 && this.rollT <= 0) this.attack();
    if (!this.blocking && inp.skill && this.rollT <= 0) this.useSkill(inp.skill);
    if (inp.interact) this.pickUp();

    const body = this.player.body as Phaser.Physics.Arcade.Body;
    if (this.rollT > 0) {
      this.rollT -= dt;
      if (this.rollT <= 0) this.puff(this.player.x, this.player.y + 6);
      body.setVelocity(this.rollDir.x * P.rollSpeed, this.rollDir.y * P.rollSpeed);
      this.ghostT -= dt;
      if (this.ghostT <= 0) {
        this.ghostT = 0.035;
        const g = this.add.image(this.player.x, this.player.y, 'player').setScale(HERO_SCALE).setFlipX(this.player.flipX).setAngle(this.player.angle).setAlpha(0.45).setTint(0x7fc8e8).setDepth(this.player.y - 1);
        this.tweens.add({ targets: g, alpha: 0, duration: 180, onComplete: () => g.destroy() });
      }
      // 구르기: 구르는 방향으로 한 바퀴(360도) 회전
      const t = 1 - this.rollT / P.rollTime;
      this.player.setFlipX(this.rollDir.x < 0).setAngle(t * 360 * (this.rollDir.x < 0 ? -1 : 1));
    } else {
      const sp = this.cs.speed * (this.blocking ? this.guard!.slow : 1);
      body.setVelocity(mv.x * sp, mv.y * sp);
      this.player.setFlipX(this.aim.x < 0).setAngle(0);
    }

    this.drawLoadBar();
    // 조준점
    this.fx.fillStyle(0xffffff, 0.5);
    this.fx.fillRect(Math.round(this.player.x + this.aim.x * 18) - 1, Math.round(this.player.y + this.aim.y * 18) - 1, 2, 2);
  }

  private nearestTarget() {
    let best: Target | null = null, bd = Infinity;
    for (const d of this.targets) {
      const dist = Phaser.Math.Distance.Between(d.s.x, d.s.y, this.player.x, this.player.y);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  // ───────────── 공격 (맨손 주먹, 검 연속 베기) ─────────────
  private attack() {
    const h = this.hand;
    const sw = h.combo ? h.combo[this.comboStep] : null;
    this.cs = calcStats(h, fatigueMods(this.armLoad));
    const range = this.cs.range * (sw?.range ?? 1), dmg = this.cs.dmg * (sw?.dmg ?? 1);
    this.attackCd = this.cs.atkCd * (sw?.cd ?? 1);
    this.armLoad = Math.min(FATIGUE.max, this.armLoad + FATIGUE.perPunch);
    this.restT = 0;
    const ang = this.aim.angle();
    const slash = this.add.image(this.player.x, this.player.y, 'slash').setOrigin(4 / 34, 0.5).setRotation(ang)
      .setScale(range / 28).setFlipY(!!sw && sw.to < sw.from).setDepth(this.player.y + 20);
    this.tweens.add({ targets: slash, alpha: 0, duration: 130, onComplete: () => slash.destroy() });
    if (sw && h.combo) {
      this.swing = sw; this.swingT = 0; this.swingAng = ang;
      this.comboStep = (this.comboStep + 1) % h.combo.length;
      this.comboT = 0; this.comboLimit = this.attackCd + (h.comboWindow ?? 0);
    }
    for (const d of this.targets) {
      const v = V(d.s.x - this.player.x, d.s.y - this.player.y);
      if (v.length() <= range + d.r && Math.abs(Phaser.Math.Angle.Wrap(v.angle() - ang)) <= this.cs.arc) {
        this.hitTarget(d, dmg);
      }
    }
  }

  /** 맞으면 하얗게 번쩍. 피해는 안에서만 계산한다 (숫자는 띄우지 않음). 허수아비와 시험용 적은 쓰러지지 않는다 */
  private hitTarget(d: Target, dmg: number) {
    d.flashT = 0.1;
    if (d.enemy) d.enemy.hp -= takenDamage(dmg, d.enemy.st.def);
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

  /** 손에 든 검: 평소엔 아래 앞으로 들고, 벨 때는 조준 방향을 중심으로 휘두른다 */
  private drawHeldSword(_dt: number) {
    const on = this.hand.id === 'sword' && this.rollT <= 0 && this.deadT <= 0;
    this.heldSword.setVisible(on);
    if (!on) return;
    const f = this.player.flipX ? -1 : 1;
    let x: number, y: number, ang: number;
    if (this.swing) {
      const k = Phaser.Math.Easing.Cubic.Out(Math.min(1, this.swingT / SWING_TIME));
      ang = this.swingAng + Phaser.Math.Linear(this.swing.from, this.swing.to, k);
      x = this.player.x + Math.cos(this.swingAng) * 3; y = this.player.y + 2 + Math.sin(this.swingAng) * 3;
    } else {
      ang = f > 0 ? 0.6 : Math.PI - 0.6; // 칼끝이 아래 앞을 향함
      x = this.player.x + 4.8 * f; y = this.player.y + 3.8;
    }
    this.heldSword.setPosition(x, y).setRotation(ang + Math.PI / 2)
      .setDepth(this.player.depth + (Math.sin(ang) < -0.3 ? -0.5 : 0.5));
  }

  /** 왼손 방패: 평소엔 몸 옆, 막는 동안은 조준 방향 앞으로 든다 */
  private drawHeldShield() {
    const on = !!this.equip.left && this.rollT <= 0 && this.deadT <= 0;
    this.heldShield.setVisible(on);
    if (!on) return;
    const f = this.player.flipX ? -1 : 1;
    if (this.blocking) {
      this.heldShield.setPosition(this.player.x + this.aim.x * 6, this.player.y + 2 + this.aim.y * 5)
        .setDepth(this.player.depth + (this.aim.y < -0.3 ? -0.5 : 0.6));
    } else {
      this.heldShield.setPosition(this.player.x - 4.5 * f, this.player.y + 3).setDepth(this.player.depth - 0.5);
    }
  }

  // ───────────── 기술 (지금은 검의 Q: 검기, 임시) ─────────────
  private useSkill(slot: SkillSlot) {
    const id = this.hand.skills[slot];
    if (!id || (this.skillCd[id] ?? 0) > 0) return;
    const sk = SKILLS[id];
    this.skillCd[id] = sk.cd;
    const ang = this.aim.angle();
    const s = this.add.image(this.player.x + this.aim.x * 8, this.player.y + this.aim.y * 8, 'slash')
      .setRotation(ang).setScale(0.8).setTint(0xb8e0ff).setDepth(this.player.y + 20);
    this.waves.push({ s, dir: this.aim.clone(), dist: 0, reach: sk.reach, speed: sk.speed, dmg: sk.dmg, hit: new Set() });
  }

  private updateWaves(dt: number) {
    for (const k of Object.keys(this.skillCd)) this.skillCd[k] -= dt;
    this.waves = this.waves.filter((w) => {
      const step = w.speed * dt;
      w.s.x += w.dir.x * step; w.s.y += w.dir.y * step; w.dist += step;
      w.s.setDepth(w.s.y + 20).setAlpha(Math.min(1, (w.reach - w.dist) / 24));
      for (const d of this.targets) {
        if (w.hit.has(d)) continue;
        if (Phaser.Math.Distance.Between(w.s.x, w.s.y, d.s.x, d.s.y) <= 8 + d.r) { w.hit.add(d); this.hitTarget(d, w.dmg); }
      }
      const c = Math.floor(w.s.x / T), r = Math.floor((w.s.y - OY) / T);
      if (w.dist >= w.reach || this.grid[r]?.[c] !== 0) { w.s.destroy(); return false; }
      return true;
    });
  }

  // ───────────── 줍기와 인벤토리 ─────────────
  private placeItem(id: string, x: number, y: number) {
    const s = this.add.image(x, y, ITEMS[id].texture).setScale(HERO_SCALE).setAngle(60).setDepth(y - 4);
    const label = this.add.text(x, y - 10, 'F 줍기', {
      fontFamily: '"Noto Sans KR", sans-serif', fontSize: '5px', fontStyle: 'bold', color: '#e8c45a', stroke: '#100c18', strokeThickness: 1.5,
    }).setOrigin(0.5).setDepth(7000).setResolution(8).setVisible(false);
    this.ground.push({ id, s, label });
  }

  private nearestGround() {
    const pb = this.player.body as Phaser.Physics.Arcade.Body;
    let best: Ground | null = null, bd = 16;
    for (const g of this.ground) {
      const d = Phaser.Math.Distance.Between(g.s.x, g.s.y, pb.center.x, pb.center.y);
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }

  /** 가까이 가면 "F 줍기"가 뜬다 */
  private updateGround() {
    const near = this.deadT <= 0 ? this.nearestGround() : null;
    for (const g of this.ground) g.label.setVisible(g === near);
  }

  private pickUp() {
    const g = this.nearestGround();
    if (!g) return;
    this.ground = this.ground.filter((x) => x !== g);
    g.s.destroy(); g.label.destroy();
    this.bag.push(g.id);
    const name = ITEMS[g.id].name;
    hud.toast(`${name}${hasBatchim(name) ? '을' : '를'} 주웠다 · Tab 인벤토리`);
  }

  private static SLOTS: EquipSlot[] = ['right', 'left'];

  private invRows(): InvRow[] {
    const rows: InvRow[] = GameScene.SLOTS.map((k) => ({ head: SLOT_NAMES[k], name: this.equip[k] ? ITEMS[this.equip[k]!].name : '비어 있음' }));
    if (this.bag.length) for (const id of this.bag) rows.push({ head: '가방', name: ITEMS[id].name });
    else rows.push({ head: '가방', name: '비어 있음', empty: true });
    return rows;
  }

  private renderInv() {
    hud.showInv(this.invRows(), this.invSel, (i) => { this.invSel = i; this.invUse(); });
  }

  private toggleInv() {
    if (!hud.started || this.deadT > 0) return;
    if (hud.invOpen) {
      hud.hideInv();
      this.physics.resume();
      this.wantAttack = this.wantRoll = this.wantInteract = false; // 열려 있는 동안 누른 키는 버린다
      this.wantSkill = null;
    } else {
      this.invSel = 0;
      this.physics.pause();
      this.renderInv();
    }
  }

  private invMove(d: number) {
    const n = GameScene.SLOTS.length + this.bag.length;
    this.invSel = (this.invSel + d + n) % n;
    this.renderInv();
  }

  /** 고른 줄을 쓴다: 장비 칸이면 벗어서 가방에, 가방 아이템이면 장착 (원래 든 것은 가방으로) */
  private invUse() {
    const ns = GameScene.SLOTS.length;
    if (this.invSel < ns) {
      const k = GameScene.SLOTS[this.invSel];
      if (this.equip[k]) { this.bag.push(this.equip[k]!); this.equip[k] = null; }
    } else {
      const id = this.bag[this.invSel - ns];
      if (!id) return;
      const k = ITEMS[id].slot;
      this.bag.splice(this.invSel - ns, 1);
      if (this.equip[k]) this.bag.push(this.equip[k]!);
      this.equip[k] = id;
      this.invSel = GameScene.SLOTS.indexOf(k);
    }
    this.onEquipChange();
    this.renderInv();
  }

  private onEquipChange() {
    const r = this.equip.right, l = this.equip.left;
    this.hand = (r && ITEMS[r].hand) || HANDS.fist;
    this.guard = (l && ITEMS[l].guard) || null;
    this.cs = calcStats(this.hand, fatigueMods(this.armLoad));
    this.comboStep = 0; this.swing = null;
    hud.setChar(`${CHARACTER.label} · ${this.hand.name}${l ? ` + ${ITEMS[l].name}` : ''}`);
  }

  // ───────────── 적: 쫓아오다 예고 → 범위 공격 → 잠깐 멈춤 ─────────────
  private updateEnemy(e: Enemy, dt: number) {
    const body = e.s.body as Phaser.Physics.Arcade.Body;
    const pb = this.player.body as Phaser.Physics.Arcade.Body;
    const dx = pb.center.x - body.center.x, dy = pb.center.y - body.center.y;
    const dist = Math.hypot(dx, dy);
    e.impactT -= dt;

    if (e.state === 'chase') {
      e.restT -= dt;
      const go = this.deadT <= 0 && dist > 14;
      body.setVelocity(go ? (dx / dist) * e.st.speed : 0, go ? (dy / dist) * e.st.speed : 0);
      if (Math.abs(dx) > 2) e.face = dx > 0 ? 1 : -1;
      if (this.deadT <= 0 && e.restT <= 0 && dist <= e.next.trigger) {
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
        if (this.deadT <= 0 && this.inArea(e.atk, e.ox, e.oy, e.dir, pb.center.x, pb.center.y)) this.hurt(e.st.dmg, e.ox, e.oy);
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

  /** 플레이어(발밑 가운데)가 범위 안에 있나. 발 크기만큼 조금 넉넉하게 본다 */
  private inArea(a: AttackDef, x: number, y: number, dir: number, px: number, py: number, pad = 4) {
    const dx = px - x, dy = py - y, d = Math.hypot(dx, dy);
    if (a.shape === 'circle') return d <= a.reach + pad;
    if (a.shape === 'fan') return d <= a.reach + pad && (d < pad || Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - dir)) <= a.arc!);
    const u = dx * Math.cos(dir) + dy * Math.sin(dir), v = -dx * Math.sin(dir) + dy * Math.cos(dir);
    return u >= -pad && u <= a.reach + pad && Math.abs(v) <= a.width! / 2 + pad;
  }

  // ───────────── 맞기, 쓰러짐, 제자리 부활 ─────────────
  /** 맞기. fromX/fromY는 공격이 온 곳: 막는 중이고 앞쪽에서 왔으면 방패가 줄이거나 완전히 막는다 */
  private hurt(dmg: number, fromX?: number, fromY?: number) {
    if (this.blocking && this.guard && fromX !== undefined && fromY !== undefined) {
      const pb = this.player.body as Phaser.Physics.Arcade.Body;
      const toward = Math.atan2(fromY - pb.center.y, fromX - pb.center.x);
      if (Math.abs(Phaser.Math.Angle.Wrap(toward - this.aim.angle())) <= this.guard.arc) {
        dmg = Math.random() < this.guard.perfect ? 0 : Math.round(dmg * (1 - this.guard.reduce));
      }
    }
    if (dmg <= 0) return;
    this.hp = Math.max(0, this.hp - dmg);
    hud.setHp(this.hp, this.cs.maxHp);
    if (this.hp <= 0) {
      this.deadT = P.deadTime;
      this.rollT = 0;
      (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      this.player.setAngle(this.player.flipX ? -90 : 90);
    }
  }

  private updateDead(dt: number) {
    this.deadT -= dt;
    (this.player.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    if (this.deadT <= 0) {
      this.hp = this.cs.maxHp;
      hud.setHp(this.hp, this.cs.maxHp);
      this.player.setAngle(0);
    }
  }

  // ───────────── 팔 피로 ─────────────
  private updateFatigue(dt: number) {
    this.restT += dt;
    this.armLoad = drainLoad(this.armLoad, this.restT, dt);
    if (!this.tiredShown && this.armLoad >= FATIGUE.start) {
      this.tiredShown = true;
      this.popTired();
    } else if (this.tiredShown && this.armLoad < FATIGUE.start) this.tiredShown = false;
  }

  /** 머리 위 부담 막대: 지치기 조금 전부터 흐리게 보이고, 지치면 진해진다 (주황 → 빨강) */
  private drawLoadBar() {
    if (this.armLoad < FATIGUE.showAt) return;
    const w = 14, h = 2, x = Math.round(this.player.x - w / 2), y = Math.round(this.player.y - 15);
    const p = fatiguePenalty(this.armLoad) / FATIGUE.maxPenalty;
    const tired = this.armLoad >= FATIGUE.start;
    const a = tired ? 1 : 0.45;
    const col = tired ? Phaser.Display.Color.GetColor(255, Math.round(170 - 110 * p), 64) : 0xd8d4e8;
    this.fx.fillStyle(0x000000, 0.55 * a).fillRect(x - 1, y - 1, w + 2, h + 2);
    this.fx.fillStyle(col, a).fillRect(x, y, Math.max(1, Math.round((w * this.armLoad) / FATIGUE.max)), h);
    // 피로가 시작되는 지점 표시
    this.fx.fillStyle(0xffffff, 0.8 * a).fillRect(x + Math.round((w * FATIGUE.start) / FATIGUE.max), y - 1, 1, h + 2);
  }

  /** 지치기 시작하면 머리 위에 "지침!"이 잠깐 뜬다 */
  private popTired() {
    this.tiredText?.destroy();
    const t = (this.tiredText = this.add.text(this.player.x, this.player.y - 19, '지침!', {
      fontFamily: '"Noto Sans KR", sans-serif', fontSize: '6px', fontStyle: 'bold', color: '#ffb060', stroke: '#100c18', strokeThickness: 1.5,
    }).setOrigin(0.5).setDepth(7000).setResolution(8));
    this.tweens.add({ targets: t, y: t.y - 6, alpha: { from: 1, to: 0 }, delay: 400, duration: 500, onComplete: () => t.destroy() });
  }

  private puff(x: number, y: number) {
    for (let i = 0; i < 4; i++) {
      const d = this.add.image(x + (Math.random() - 0.5) * 8, y, 'dust').setAlpha(0.8).setDepth(y - 1);
      this.tweens.add({ targets: d, y: y - 4 - Math.random() * 4, x: d.x + (Math.random() - 0.5) * 8, alpha: 0, duration: 300, onComplete: () => d.destroy() });
    }
  }
}

/** 한글 이름 끝에 받침이 있나 (을/를 고르기) */
function hasBatchim(word: string) {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}
