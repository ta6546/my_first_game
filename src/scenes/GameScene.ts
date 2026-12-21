import Phaser from 'phaser';
import { makeArt } from '../art';
import { calcStats, CHARACTER, type Hand, HANDS, type SkillSlot, type Stats } from '../character';
import { ENEMIES } from '../enemy';
import { hud } from '../hud';
import { type Guard, ITEMS } from '../items';
import { Combat } from './combat';
import { Enemies } from './enemies';
import { Inventory } from './inventory';
import { applyView, buildRoom } from './room';
import { DOOR_X, HERO_SCALE, OY, P, T, type Target, V, type V2 } from './shared';

// 지금은 시험장: 거점 한 곳, 허수아비와 시험용 대검 괴물, 바닥의 검과 나무 방패. 탑 입구는 막혀 있다.
// 이 파일은 플레이어(이동, 구르기, 막기, 맞기, 쓰러짐)와 입력, 매 프레임 순서를 맡는다.
// 공격과 기술은 combat.ts, 적은 enemies.ts, 줍기와 인벤토리는 inventory.ts, 방은 room.ts

interface Input {
  mv: V2; aim: V2 | null; attack: boolean; roll: boolean; skill: SkillSlot | null; interact: boolean;
}

export class GameScene extends Phaser.Scene {
  hand: Hand = HANDS.fist;
  cs!: Stats;
  hp = 6;
  player!: Phaser.Physics.Arcade.Sprite;
  targets: Target[] = [];
  deadT = 0;
  guard: Guard | null = null; // 왼손 방패의 막기 성능
  blocking = false;
  grid: number[][] = [];
  walls!: Phaser.Physics.Arcade.StaticGroup;
  combat!: Combat;
  foes!: Enemies;
  inv!: Inventory;
  private fx!: Phaser.GameObjects.Graphics;

  // 플레이어 상태
  aim = V(0, -1);
  attackCd = 0;
  rollT = 0; private rollCd = 0; private rollDir = V();
  private ghostT = 0;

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
    ({ grid: this.grid, walls: this.walls } = buildRoom(this));
    this.fx = this.add.graphics().setDepth(5500);

    this.player = this.physics.add.sprite(DOOR_X, OY + 10 * T, 'player');
    // 그림은 64px, 판정은 발밑 30x30 (그림 기준 픽셀). 월드에서는 1/3 크기
    this.player.setScale(HERO_SCALE).body!.setSize(30, 30).setOffset(17, 32);
    this.physics.add.collider(this.player, this.walls);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    applyView(this);

    this.foes = new Enemies(this);
    this.inv = new Inventory(this);
    this.placeDummy(27 * T, OY + 7 * T);
    this.foes.place(ENEMIES.greatsword, 14 * T, OY + 5 * T);
    this.inv.place('sword', 23 * T, OY + 10 * T);
    this.inv.place('woodShield', 25 * T, OY + 11 * T);
    this.combat = new Combat(this);

    this.bindKeys();
    hud.setHp(this.hp, this.cs.maxHp);
    hud.setChar(`${CHARACTER.label} · ${this.hand.name}`);
    (window as unknown as { scene: GameScene }).scene = this;
  }

  private bindKeys() {
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,K,SPACE,T') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-J', () => (this.wantAttack = true));
    kb.on('keydown-SPACE', () => (this.wantRoll = true));
    kb.on('keydown-Q', () => (this.wantSkill = 'q'));
    // 인벤토리: Tab으로 열고 닫는다. 열려 있으면 W/S로 칸 고르기, A/D로 가방 갈래, F/Enter로 장착·벗기
    kb.addCapture('TAB');
    kb.on('keydown-TAB', () => this.inv.toggle());
    kb.on('keydown-F', () => (hud.invOpen ? this.inv.use() : (this.wantInteract = true)));
    kb.on('keydown-ENTER', () => hud.invOpen && this.inv.use());
    for (const k of ['W', 'UP']) kb.on(`keydown-${k}`, () => hud.invOpen && this.inv.move(-1));
    for (const k of ['S', 'DOWN']) kb.on(`keydown-${k}`, () => hud.invOpen && this.inv.move(1));
    for (const k of ['A', 'LEFT']) kb.on(`keydown-${k}`, () => hud.invOpen && this.inv.switchTab(-1));
    for (const k of ['D', 'RIGHT']) kb.on(`keydown-${k}`, () => hud.invOpen && this.inv.switchTab(1));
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
  }

  /** 이번 프레임에 누른 키를 버린다 */
  clearWants() {
    this.wantAttack = this.wantRoll = this.wantInteract = false;
    this.wantSkill = null;
  }

  private placeDummy(x: number, y: number) {
    const s = this.physics.add.sprite(x, y, 'dummy').setImmovable(true);
    s.body!.setSize(8, 4).setOffset(2, 12);
    s.setDepth(s.y);
    this.physics.add.collider(this.player, s);
    this.targets.push({ s, flashT: 0, r: 4 });
  }

  // ───────────── 매 프레임 ─────────────
  update(_time: number, delta: number) {
    if (!hud.started || hud.invOpen) return;
    const dt = Math.min(delta / 1000, 0.05);
    this.fx.clear();
    if (this.deadT > 0) this.updateDead(dt);
    else this.updatePlayer(dt, this.humanInput());
    this.combat.update(dt);
    this.inv.update();
    this.foes.update(dt);
    for (const d of this.targets) {
      d.flashT -= dt;
      d.s.setTintMode(d.flashT > 0 ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
      if (d.flashT > 0) d.s.setTint(0xffffff); else d.s.clearTint();
    }
    this.player.setDepth(this.player.body!.bottom); // 발 위치로 앞뒤를 정한다
    this.clearWants();
  }

  private humanInput(): Input {
    const k = this.keys;
    const mv = V(
      (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0),
      (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0),
    ).normalize();
    // 조준: 자동 조준(가장 가까운 대상) > 마우스 > 이동 방향. 공격은 항상 직접.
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

  private updatePlayer(dt: number, inp: Input) {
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
    if (!this.blocking && inp.attack && this.attackCd <= 0 && this.rollT <= 0) this.combat.attack();
    if (!this.blocking && inp.skill && this.rollT <= 0) this.combat.useSkill(inp.skill);
    if (inp.interact) this.inv.pickUp();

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

  /** 장비가 바뀌면 손(공격 방식), 막기 성능, 능력치를 다시 정한다 */
  onEquipChange() {
    const r = this.inv.equip.right, l = this.inv.equip.left;
    this.hand = (r && ITEMS[r].hand) || HANDS.fist;
    this.guard = (l && ITEMS[l].guard) || null;
    this.cs = calcStats(this.hand);
    this.combat.reset();
    hud.setChar(`${CHARACTER.label} · ${this.hand.name}${l ? ` + ${ITEMS[l].name}` : ''}`);
  }

  // ───────────── 맞기, 쓰러짐, 제자리 부활 ─────────────
  /** 맞기. fromX/fromY는 공격이 온 곳: 막는 중이고 앞쪽에서 왔으면 방패가 줄이거나 완전히 막는다 */
  hurt(dmg: number, fromX?: number, fromY?: number) {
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

  private puff(x: number, y: number) {
    for (let i = 0; i < 4; i++) {
      const d = this.add.image(x + (Math.random() - 0.5) * 8, y, 'dust').setAlpha(0.8).setDepth(y - 1);
      this.tweens.add({ targets: d, y: y - 4 - Math.random() * 4, x: d.x + (Math.random() - 0.5) * 8, alpha: 0, duration: 300, onComplete: () => d.destroy() });
    }
  }
}
