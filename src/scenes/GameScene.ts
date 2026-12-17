import Phaser from 'phaser';
import { makeArt } from '../art';
import { calcStats, CHARACTER, drainLoad, FATIGUE, fatigueMods, fatiguePenalty, type Hand, HANDS, type Stats } from '../character';
import { hud } from '../hud';

// 지금은 맨손 시험장: 거점 한 곳, 허수아비만 있다. 탑 입구는 막혀 있다.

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
  rollTime: 0.28, rollSpeed: 270,
};

interface Dummy {
  s: Phaser.Physics.Arcade.Sprite;
  flashT: number;
}

export class GameScene extends Phaser.Scene {
  private hand: Hand = HANDS.fist;
  private cs!: Stats;
  private hp = 6;
  private player!: Phaser.Physics.Arcade.Sprite;
  private dummies: Dummy[] = [];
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
  private wantAttack = false; private wantRoll = false;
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

    this.player = this.physics.add.sprite(DOOR_X, OY + 10 * T, 'player');
    // 그림은 64px, 판정은 발밑 30x30 (그림 기준 픽셀). 월드에서는 1/3 크기
    this.player.setScale(HERO_SCALE).body!.setSize(30, 30).setOffset(17, 32);
    this.physics.add.collider(this.player, this.walls);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.applyView();
    this.placeDummy(27 * T, OY + 7 * T);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,SPACE,T') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-J', () => (this.wantAttack = true));
    kb.on('keydown-SPACE', () => (this.wantRoll = true));
    kb.on('keydown-T', () => {
      hud.setAuto(!hud.auto);
      hud.toast(`자동 조준 ${hud.auto ? '켜짐' : '꺼짐'}`);
    });

    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) this.usingMouse = true;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.leftButtonDown()) this.wantAttack = true;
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
    this.dummies.push({ s, flashT: 0 });
  }

  // ───────────── 매 프레임 ─────────────
  update(_time: number, delta: number) {
    if (!hud.started) return;
    const dt = Math.min(delta / 1000, 0.05);
    this.fx.clear();
    this.updateFatigue(dt);
    this.updatePlayer(dt, this.humanInput());
    for (const d of this.dummies) {
      d.flashT -= dt;
      d.s.setTintMode(d.flashT > 0 ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
      if (d.flashT > 0) d.s.setTint(0xffffff); else d.s.clearTint();
    }
    this.player.setDepth(this.player.body!.bottom); // 발 위치로 앞뒤를 정한다
    if (this.tiredText?.active) this.tiredText.setX(this.player.x);
    this.wantAttack = this.wantRoll = false;
  }

  private humanInput() {
    const k = this.keys;
    const mv = V(
      (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0),
      (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0),
    ).normalize();
    // 조준: 자동 조준(가장 가까운 허수아비) > 마우스 > 이동 방향. 공격은 항상 직접.
    let aim: V2 | null = null;
    const near = this.nearestDummy();
    if (hud.auto && near) aim = V(near.s.x - this.player.x, near.s.y - this.player.y);
    else if (this.usingMouse) {
      const p = this.input.activePointer;
      const d = V(p.worldX - this.player.x, p.worldY - this.player.y);
      if (d.lengthSq() > 4) aim = d; // 커서가 몸에 너무 가까우면 조준이 떨리지 않게 무시
    } else if (mv.lengthSq() > 0) aim = mv.clone();
    return { mv, aim, attack: this.wantAttack, roll: this.wantRoll };
  }

  private updatePlayer(dt: number, inp: { mv: V2; aim: V2 | null; attack: boolean; roll: boolean }) {
    const mv = inp.mv;
    if (inp.aim && inp.aim.lengthSq() > 1e-6) this.aim.copy(inp.aim).normalize();
    this.attackCd -= dt; this.rollCd -= dt;

    if (inp.roll && this.rollCd <= 0 && this.rollT <= 0) {
      this.rollT = P.rollTime;
      this.rollCd = this.cs.rollCd;
      this.rollDir.copy(mv.lengthSq() > 0 ? mv : this.aim).normalize();
      this.puff(this.player.x, this.player.y + 6);
    }
    if (inp.attack && this.attackCd <= 0 && this.rollT <= 0) this.punch();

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
      body.setVelocity(mv.x * this.cs.speed, mv.y * this.cs.speed);
      this.player.setFlipX(this.aim.x < 0).setAngle(0);
    }

    this.drawLoadBar();
    // 조준점
    this.fx.fillStyle(0xffffff, 0.5);
    this.fx.fillRect(Math.round(this.player.x + this.aim.x * 18) - 1, Math.round(this.player.y + this.aim.y * 18) - 1, 2, 2);
  }

  private nearestDummy() {
    let best: Dummy | null = null, bd = Infinity;
    for (const d of this.dummies) {
      const dist = Phaser.Math.Distance.Between(d.s.x, d.s.y, this.player.x, this.player.y);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  // ───────────── 주먹 ─────────────
  private punch() {
    this.cs = calcStats(this.hand, fatigueMods(this.armLoad));
    this.attackCd = this.cs.atkCd;
    this.armLoad = Math.min(FATIGUE.max, this.armLoad + FATIGUE.perPunch);
    this.restT = 0;
    const slash = this.add.image(this.player.x, this.player.y, 'slash').setOrigin(4 / 34, 0.5).setRotation(this.aim.angle())
      .setScale(this.cs.range / 28).setDepth(this.player.y + 20);
    this.tweens.add({ targets: slash, alpha: 0, duration: 130, onComplete: () => slash.destroy() });
    const ang = this.aim.angle();
    for (const d of this.dummies) {
      const v = V(d.s.x - this.player.x, d.s.y - this.player.y);
      if (v.length() <= this.cs.range + 4 && Math.abs(Phaser.Math.Angle.Wrap(v.angle() - ang)) <= this.cs.arc) {
        d.flashT = 0.1; // 피해(this.cs.dmg)는 안에서만 계산한다. 허수아비는 쓰러지지 않는다
      }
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
