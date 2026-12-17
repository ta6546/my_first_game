import Phaser from 'phaser';
import { makeArt } from '../art';
import { Bot, BOT_NAMES, type BotKind, type Input, type View } from '../bot';
import { type Character, current, describe, JOBS, statsOf, type Stats } from '../character';
import { openCreator } from '../creator';
import { hud } from '../hud';
import { test } from '../test';

const T = 16; // 타일 크기
const COLS = 40, ROWS = 22;
const OY = 4; // 640x360 화면에 352px 방을 가운데 놓기 위한 여백
const DOOR = [19, 20]; // 위쪽 벽의 문 위치 (열)
const DOOR_X = 20 * T;
const HUB = { c0: 9, c1: 30, r1: 12 }; // 거점은 이 범위만 바닥

// 보이는 범위 1280x720 기준: 캔버스 1920x1080을 4.5배 확대 → 가로 약 27칸, 세로 15칸
const ZOOM = 4.5;
const HERO_SCALE = 1 / 3; // 64px 그림을 월드 단위로 줄이는 비율

type V2 = Phaser.Math.Vector2;
const V = (x = 0, y = 0) => new Phaser.Math.Vector2(x, y);

// ───────────── 수치 (손맛 조절은 여기서, 직업/특성별 수치는 character.ts) ─────────────
const P = {
  speed: 110,
  bulletSpeed: 320, bulletLife: 0.7,
  aimCharge: 0.35, aimDmg: 3, aimSpeed: 480, // 정조준: 잠깐 멈춰 조준한 뒤 관통하는 강한 한 발
  pushRange: 30, pushArc: 1.2, pushKnock: 230, // 밀치기: 앞쪽 적을 밀어내고 공격을 끊는다
  parryMiss: 0.3, // 패링 실패 시 경직
  guardTime: 0.5, // 패링 성공 후 이 시간 동안 들어오는 공격을 전부 막는다 (막는 동안은 이동만 가능)
  rollTime: 0.28, rollSpeed: 270,
  hurtInvuln: 0.9,
};

interface Kind {
  name: 'imp' | 'brute' | 'dummy'; label: string; tex: string; hp: number; speed: number; range: number;
  windup: number; attack: number; recover: number; stun: number; dmg: number;
}
const KINDS: Record<'imp' | 'brute' | 'dummy', Kind> = {
  // 잡귀: 멈칫한 뒤 직선으로 돌진
  imp: { name: 'imp', label: '잡귀', tex: 'imp', hp: 2, speed: 52, range: 48, windup: 0.45, attack: 0.2, recover: 0.6, stun: 1.2, dmg: 1 },
  // 덩치: 빨간 영역을 보여 준 뒤 앞쪽을 내려침
  brute: { name: 'brute', label: '덩치', tex: 'brute', hp: 6, speed: 30, range: 30, windup: 0.75, attack: 0.15, recover: 0.9, stun: 1.6, dmg: 2 },
  // 거점의 허수아비: 맞기만 한다
  dummy: { name: 'dummy', label: '허수아비', tex: 'dummy', hp: Infinity, speed: 0, range: 0, windup: 0, attack: 0, recover: 0, stun: 0.6, dmg: 0 },
};

interface Enemy {
  s: Phaser.Physics.Arcade.Sprite;
  k: Kind;
  hp: number;
  state: 'chase' | 'windup' | 'attack' | 'recover' | 'stun';
  t: number;
  dir: V2;
  hitDone: boolean;
  knockT: number;
  flashT: number;
  mark?: Phaser.GameObjects.Image;
  inWallT: number; // 벽 안에 겹쳐 있던 시간 (자동 테스트 검사용)
}

const BOT_ORDER: (BotKind | null)[] = [null, 'random', 'novice', 'expert'];
let botKind: BotKind | null = test.on ? test.bot : null; // 방을 넘어가도 유지

export class GameScene extends Phaser.Scene {
  private room = 0; // 0 = 거점
  private hp = 6;
  private char!: Character;
  private cs!: Stats;
  private player!: Phaser.Physics.Arcade.Sprite;
  private weaponImg!: Phaser.GameObjects.Image;
  private board?: Phaser.GameObjects.Image;
  private enemies: Enemy[] = [];
  private bullets: Phaser.Physics.Arcade.Image[] = [];
  private grid: number[][] = [];
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private doorTiles: Phaser.GameObjects.Image[] = [];
  private doorBlock: Phaser.Physics.Arcade.Image[] = [];
  private doorOpen = false;
  private fx!: Phaser.GameObjects.Graphics;
  private roomTime = 0;

  // 플레이어 상태
  private aim = V(0, -1);
  private moveDir = V(0, -1);
  private attackCd = 0; private altCd = 0;
  private parryT = 0; private parryMiss = 0; private guardT = 0;
  private aimT = 0; // 정조준 중
  private swingT = 0; // 근접 무기 휘두르는 모습
  private rollT = 0; private rollCd = 0; private rollDir = V();
  private invuln = 0; private slowT = 0;
  private hitstop = 0;
  private dead = false;
  private ghostT = 0;
  private lastHitBy = '';

  // 입력
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private wantAttack = false; private wantAlt = false; private wantRoll = false;
  private usingMouse = false;
  private bot: Bot | null = null;

  constructor() {
    super('Game');
  }

  private get hub() {
    return this.room === 0;
  }

  init(data: { room?: number; hp?: number }) {
    this.room = data.room ?? (test.on ? 1 : 0);
    this.char = test.on ? { job: test.job, age: 'mid', traits: [] } : current;
    this.cs = statsOf(this.char);
    this.hp = data.hp ?? this.cs.maxHp;
    Object.assign(this, {
      enemies: [], bullets: [], doorTiles: [], doorBlock: [], doorOpen: false, dead: false, roomTime: 0, board: undefined,
      attackCd: 0, altCd: 0, parryT: 0, parryMiss: 0, guardT: 0, aimT: 0, swingT: 0, rollT: 0, rollCd: 0, invuln: 0, slowT: 0, hitstop: 0,
    });
  }

  preload() {
    if (!this.textures.exists('player')) makeArt(this);
  }

  create() {
    if (test.on && !test.cur) test.newRun();
    this.buildRoom();
    this.fx = this.add.graphics().setDepth(5500);

    this.player = this.physics.add.sprite(DOOR_X, OY + (this.hub ? 10 : ROWS - 3) * T, 'player');
    // 그림은 64px, 판정은 발밑 30x30 (그림 기준 픽셀). 월드에서는 1/3 크기
    this.player.setScale(HERO_SCALE).body!.setSize(30, 30).setOffset(17, 32);
    this.weaponImg = this.add.image(0, 0, 'gun');
    this.physics.add.collider(this.player, this.walls);
    // 확대한 카메라가 플레이어를 부드럽게 따라간다
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.applyView();

    if (this.hub) this.buildHub();
    else this.spawnEnemies();
    this.setBot(botKind);
    this.refreshChar();

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,K,SPACE,T,R,B,F') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-J', () => (this.wantAttack = true));
    kb.on('keydown-K', () => (this.wantAlt = true));
    kb.on('keydown-SPACE', () => (this.wantRoll = true));
    kb.on('keydown-F', () => this.interact());
    kb.on('keydown-T', () => {
      hud.setAuto(!hud.auto);
      hud.toast(`자동 조준 ${hud.auto ? '켜짐' : '꺼짐'}`);
    });
    kb.on('keydown-B', () => {
      const next = BOT_ORDER[(BOT_ORDER.indexOf(botKind) + 1) % BOT_ORDER.length];
      this.setBot(next);
      hud.toast(next ? `봇 플레이: ${BOT_NAMES[next]}` : '봇 꺼짐 (직접 플레이)');
    });
    kb.on('keydown-R', () => this.dead && this.restartRun());

    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) this.usingMouse = true;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.rightButtonDown()) this.wantAlt = true;
      else if (p.leftButtonDown()) this.wantAttack = true;
    });

    hud.setRoom(this.room);
    hud.setLeft(this.hub ? -1 : this.enemies.length);
    hud.setPrompt(null);
    hud.onRestart = () => this.restartRun();
    (window as unknown as { scene: GameScene }).scene = this;
  }

  /** 카메라 배율과 경계를 정한다. 방이 화면보다 작으면 가운데에 둔다 */
  private applyView() {
    const cam = this.cameras.main, z = ZOOM;
    const vw = this.scale.width / z, vh = this.scale.height / z;
    const b = this.hub
      ? { x: (HUB.c0 - 1) * T, y: 0, w: (HUB.c1 - HUB.c0 + 3) * T, h: OY + (HUB.r1 + 2) * T }
      : { x: 0, y: 0, w: COLS * T, h: OY * 2 + ROWS * T };
    if (b.w < vw) { b.x -= (vw - b.w) / 2; b.w = vw; }
    if (b.h < vh) { b.y -= (vh - b.h) / 2; b.h = vh; }
    cam.setZoom(z).setBounds(b.x, b.y, b.w, b.h);
  }

  /** 캐릭터가 바뀌면 능력치, 체력, 무기 모습을 다시 맞춘다 */
  private refreshChar() {
    if (this.hub) {
      this.char = current;
      this.cs = statsOf(this.char);
      this.hp = this.cs.maxHp;
    }
    const tex = { bat: 'bat', pistol: 'gun', knife: 'knife' }[JOBS[this.char.job].weapon];
    this.weaponImg.setTexture(tex).setOrigin(tex === 'gun' ? 0.2 : 0.15, 0.4);
    hud.setHp(this.hp, this.cs.maxHp);
    hud.setChar(`${describe(this.char)} · ${this.cs.weapon.name}`);
  }

  private setBot(kind: BotKind | null) {
    botKind = kind;
    this.bot = kind ? new Bot(kind) : null;
    if (this.bot) this.bot.onStuck = () => test.cur && test.cur.stuck++;
    hud.setBot(kind ? BOT_NAMES[kind] : null);
  }

  // ───────────── 방 만들기 ─────────────
  private buildRoom() {
    const grid: number[][] = Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => {
        if (this.hub) return r === 0 || r > HUB.r1 || c < HUB.c0 || c > HUB.c1 ? 1 : 0;
        return r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1 ? 1 : 0;
      }),
    );
    // 기둥 몇 개 (시작 위치, 문 앞 통로는 비워 둔다)
    const count = this.hub ? 0 : Phaser.Math.Between(3, 6);
    for (let i = 0, tries = 0; i < count && tries < 100; tries++) {
      const w = Phaser.Math.Between(1, 3), h = Phaser.Math.Between(1, 3);
      const c = Phaser.Math.Between(3, COLS - 4 - w), r = Phaser.Math.Between(3, ROWS - 5 - h);
      if (c + w > 16 && c < 24) continue; // 가운데 세로 통로 비우기
      for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) grid[y][x] = 1;
      i++;
    }
    this.grid = grid;

    this.walls = this.physics.add.staticGroup();
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const x = c * T + T / 2, y = OY + r * T + T / 2;
        const edge = grid[r][c] && [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dr, dc]) => grid[r + dr]?.[c + dc] === 0);
        if (r === 0 && DOOR.includes(c)) {
          this.doorTiles.push(this.add.image(x, y, 'door_closed').setDepth(y + 8));
          const b = this.physics.add.staticImage(x, y, 'door_closed').setVisible(false);
          this.doorBlock.push(b);
          this.walls.add(b);
        } else if (grid[r][c]) {
          // 거점은 바깥쪽 벽을 그리지 않는다 (가장자리만)
          if (!this.hub || edge) this.walls.add(this.add.image(x, y, 'wall').setDepth(y + 8));
        } else {
          const v = Math.random();
          this.add.image(x, y, v < 0.04 ? 'floor2' : v < 0.15 ? 'floor1' : 'floor0').setDepth(-1000);
        }
      }
    this.walls.refresh();
  }

  private buildHub() {
    this.board = this.add.image(14 * T, OY + 7 * T, 'board');
    this.board.setDepth(this.board.y + 6);
    this.walls.add(this.physics.add.staticImage(14 * T, OY + 7 * T + 2, 'board').setVisible(false).setSize(16, 6));
    const s = this.physics.add.sprite(27 * T, OY + 7 * T, 'dummy').setImmovable(true);
    s.body!.setSize(8, 4).setOffset(2, 12);
    this.physics.add.collider(this.player, s);
    this.enemies.push({ s, k: KINDS.dummy, hp: Infinity, state: 'chase', t: 0, dir: V(), hitDone: false, knockT: 0, flashT: 0, inWallT: 0 });
    // 탑 입구는 항상 열려 있다
    this.doorOpen = true;
    for (const d of this.doorTiles) d.setTexture('door_open');
    for (const b of this.doorBlock) b.destroy();
  }

  private interact() {
    if (!this.hub || this.dead || hud.paused) return;
    if (this.board && Phaser.Math.Distance.Between(this.player.x, this.player.y, this.board.x, this.board.y + 8) < 26) {
      openCreator(() => this.refreshChar());
    }
  }

  private isWall(x: number, y: number) {
    const c = Math.floor(x / T), r = Math.floor((y - OY) / T);
    if (r === 0 && DOOR.includes(c)) return !this.doorOpen;
    return this.grid[r]?.[c] !== 0;
  }

  private spawnEnemies() {
    const n = 2 + this.room;
    for (let i = 0; i < n; i++) {
      const kind = this.room >= 2 && i % 3 === 2 ? KINDS.brute : KINDS.imp;
      let x = 0, y = 0;
      for (let tries = 0; tries < 50; tries++) {
        x = Phaser.Math.Between(2, COLS - 3) * T + T / 2;
        y = OY + Phaser.Math.Between(2, ROWS - 8) * T + T / 2;
        const blocked = this.isWall(x, y) || this.isWall(x - T, y) || this.isWall(x + T, y);
        if (!blocked && Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) > 120) break;
      }
      const s = this.physics.add.sprite(x, y, kind.tex);
      if (kind === KINDS.brute) s.body!.setSize(12, 6).setOffset(4, 10);
      else s.body!.setSize(8, 5).setOffset(2, 6);
      this.physics.add.collider(s, this.walls);
      this.enemies.push({ s, k: kind, hp: kind.hp, state: 'chase', t: Math.random() * 0.5, dir: V(), hitDone: false, knockT: 0, flashT: 0, inWallT: 0 });
    }
    for (const a of this.enemies) for (const b of this.enemies) if (a !== b) this.physics.add.collider(a.s, b.s);
  }

  // ───────────── 매 프레임 ─────────────
  update(_time: number, delta: number) {
    if ((!hud.started && !test.on) || hud.paused) return;
    const dt = Math.min(delta / 1000, 0.05);
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      if (this.hitstop <= 0) this.physics.resume();
      return;
    }
    this.roomTime += dt;
    if (test.cur) test.cur.gameTime += dt;
    this.fx.clear();
    if (!this.dead) this.updatePlayer(dt, this.bot && !this.hub ? this.bot.think(this.view(), dt) : this.humanInput());
    this.updateBullets(dt);
    for (const e of [...this.enemies]) this.updateEnemy(e, dt);
    this.player.setDepth(this.player.body!.bottom); // 발 위치로 앞뒤를 정한다
    this.wantAttack = this.wantAlt = this.wantRoll = false;
    if (test.on) this.checkBugs();
    if (this.hub) this.hubPrompt();

    // 열린 문 칸에 들어서야 다음 방 (거점에서는 탑 1번 방)
    if (this.doorOpen && !this.dead && this.player.y < OY + 10 && Math.abs(this.player.x - DOOR_X) < T) {
      if (this.hub) return void this.scene.restart({ room: 1, hp: this.cs.maxHp });
      if (test.cur) test.cur.room = Math.min(this.room + 1, test.roomCap);
      if (test.on && this.room + 1 > test.roomCap) return this.endTestRun('cleared');
      const heal = this.cs.unlucky && Math.random() < 0.5 ? 0 : this.cs.roomHeal;
      this.scene.restart({ room: this.room + 1, hp: Math.min(this.cs.maxHp, this.hp + heal) });
    }
  }

  private hubPrompt() {
    const p = this.player;
    if (this.board && Phaser.Math.Distance.Between(p.x, p.y, this.board.x, this.board.y + 8) < 26) hud.setPrompt('F: 게시판 (누구로 도전할지 정하기)');
    else if (p.y < OY + 3 * T && Math.abs(p.x - DOOR_X) < 2 * T) hud.setPrompt('위로 들어가면 탑으로');
    else hud.setPrompt(null);
  }

  private humanInput(): Input {
    const k = this.keys;
    const mv = V(
      (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0),
      (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0),
    ).normalize();
    // 조준: 자동 조준(가장 가까운 적) > 마우스 > 이동 방향. 공격은 항상 직접.
    let aim: V2 | null = null;
    const near = this.nearestEnemy();
    if (hud.auto && near) aim = V(near.s.x - this.player.x, near.s.y - this.player.y);
    else if (this.usingMouse) {
      const p = this.input.activePointer;
      const d = V(p.worldX - this.player.x, p.worldY - this.player.y);
      if (d.lengthSq() > 4) aim = d; // 커서가 몸에 너무 가까우면 조준이 떨리지 않게 무시
    } else if (mv.lengthSq() > 0) aim = mv.clone();
    return { mv, aim, attack: this.wantAttack, alt: this.wantAlt, roll: this.wantRoll };
  }

  private busy() {
    return this.parryT > 0 || this.guardT > 0 || this.parryMiss > 0 || this.aimT > 0;
  }

  private view(): View {
    return {
      px: this.player.x, py: this.player.y,
      enemies: this.enemies.filter((e) => e.k !== KINDS.dummy).map((e) => ({ x: e.s.x, y: e.s.y, state: e.state, t: e.t, dir: e.dir, kind: e.k.name as 'imp' | 'brute' })),
      alt: this.cs.weapon.alt,
      altReady: this.altCd <= 0 && this.rollT <= 0 && !this.busy(),
      melee: this.cs.weapon.type === 'melee',
      range: this.cs.weapon.range,
      doorOpen: this.doorOpen, doorX: DOOR_X, doorY: OY,
    };
  }

  private updatePlayer(dt: number, inp: Input) {
    const mv = inp.mv;
    const w = this.cs.weapon;
    if (mv.lengthSq() > 0) this.moveDir.copy(mv);
    if (inp.aim && inp.aim.lengthSq() > 1e-6) this.aim.copy(inp.aim).normalize();

    this.attackCd -= dt; this.altCd -= dt; this.rollCd -= dt; this.invuln -= dt; this.slowT -= dt; this.swingT -= dt;

    // 패링: 자세(parryT) → 성공하면 막기(guardT), 빗나가면 경직(parryMiss)
    if (this.parryT > 0) {
      this.parryT -= dt;
      if (this.parryT <= 0) this.parryMiss = P.parryMiss;
    } else if (this.parryMiss > 0) this.parryMiss -= dt;
    if (this.guardT > 0) this.guardT -= dt;
    // 정조준: 다 모으면 발사
    if (this.aimT > 0) {
      this.aimT -= dt;
      this.fx.lineStyle(1, 0xff4040, 0.4 + 0.6 * (1 - this.aimT / P.aimCharge));
      this.fx.lineBetween(this.player.x + this.aim.x * 12, this.player.y + 1 + this.aim.y * 10, this.player.x + this.aim.x * 200, this.player.y + this.aim.y * 200);
      if (this.aimT <= 0) this.fire(P.aimDmg, P.aimSpeed, true);
    }
    const busy = this.busy();
    const rooted = this.parryMiss > 0 || this.aimT > 0;

    if (inp.roll && this.rollCd <= 0 && !busy && this.rollT <= 0) {
      this.rollT = P.rollTime;
      this.rollCd = this.cs.rollCd;
      this.rollDir.copy(mv.lengthSq() > 0 ? mv : this.aim).normalize();
      this.puff(this.player.x, this.player.y + 6);
      if (test.cur) test.cur.rolls++;
    }
    if (inp.alt && this.altCd <= 0 && this.rollT <= 0 && !busy) this.useAlt();
    if (inp.attack && this.attackCd <= 0 && this.rollT <= 0 && !this.busy()) {
      if (w.type === 'gun') this.fire(w.dmg, P.bulletSpeed, false);
      else this.melee();
    }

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
    } else if (rooted) body.setVelocity(0, 0);
    else {
      const sp = P.speed * (this.slowT > 0 ? 0.6 : 1);
      body.setVelocity(mv.x * sp, mv.y * sp);
    }

    // 구르기: 구르는 방향으로 한 바퀴(360도) 회전
    if (this.rollT > 0) {
      const t = 1 - this.rollT / P.rollTime;
      this.player.setFlipX(this.rollDir.x < 0).setAngle(t * 360 * (this.rollDir.x < 0 ? -1 : 1));
    } else this.player.setFlipX(this.aim.x < 0).setAngle(0);

    // 무기: 조준 방향으로 들고 있다. 위를 겨누면 몸 뒤에 가려진다. 근접 무기는 휘두를 때 크게 돈다
    const swing = this.swingT > 0 ? (1 - this.swingT / 0.15) * 2.2 - 1.1 : 0;
    const ang = this.aim.angle() + swing * (this.aim.x < 0 ? -1 : 1);
    this.weaponImg.setVisible(this.rollT <= 0)
      .setPosition(this.player.x + this.aim.x * 5, this.player.y + 4 + this.aim.y * 3)
      .setRotation(ang).setFlipY(this.aim.x < 0)
      .setDepth(this.player.body!.bottom + (this.aim.y < -0.3 ? -1 : 1));

    if (this.parryT > 0) this.player.setTintMode(Phaser.TintModes.FILL).setTint(0xbfe8ff);
    else this.player.setTintMode(Phaser.TintModes.MULTIPLY).clearTint();
    this.player.setAlpha(this.invuln > 0 && this.rollT <= 0 && this.guardT <= 0 ? (Math.floor(this.invuln * 20) % 2 ? 0.3 : 1) : 1);

    // 막는 중: 몸 주위 푸른 방패
    if (this.guardT > 0) {
      this.fx.lineStyle(2, 0x8fd8ff, 0.5 + 0.5 * Math.sin(this.time.now / 40));
      this.fx.strokeCircle(this.player.x, this.player.y, 11);
    }
    // 무기 기술 쿨타임 막대 (발밑)
    if (this.altCd > 0) {
      this.fx.fillStyle(0x000000, 0.5).fillRect(this.player.x - 7, this.player.y + 10, 14, 2);
      this.fx.fillStyle(0x8fd8ff, 1).fillRect(this.player.x - 7, this.player.y + 10, Math.round(14 * (1 - this.altCd / w.altCd)), 2);
    }
    // 조준점
    this.fx.fillStyle(0xffffff, 0.5);
    this.fx.fillRect(Math.round(this.player.x + this.aim.x * 18) - 1, Math.round(this.player.y + this.aim.y * 18) - 1, 2, 2);
  }

  private nearestEnemy() {
    let best: Enemy | null = null, bd = Infinity;
    for (const e of this.enemies) {
      const d = Phaser.Math.Distance.Between(e.s.x, e.s.y, this.player.x, this.player.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ───────────── 공격 ─────────────
  /** 앞쪽 부채꼴 안의 적들 */
  private enemiesInArc(range: number, arc: number) {
    const ang = this.aim.angle();
    return this.enemies.filter((e) => {
      const d = V(e.s.x - this.player.x, e.s.y - this.player.y);
      return d.length() <= range + 4 && Math.abs(Phaser.Math.Angle.Wrap(d.angle() - ang)) <= arc;
    });
  }

  private melee() {
    const w = this.cs.weapon;
    this.attackCd = w.cd;
    this.swingT = 0.15;
    if (test.cur) test.cur.shots++;
    const slash = this.add.image(this.player.x, this.player.y, 'slash').setOrigin(4 / 34, 0.5).setRotation(this.aim.angle())
      .setScale(w.range / 28).setDepth(this.player.y + 20);
    this.tweens.add({ targets: slash, alpha: 0, duration: 130, onComplete: () => slash.destroy() });
    const targets = this.enemiesInArc(w.range, w.arc);
    if (test.cur && targets.length) test.cur.shotHits++;
    for (const e of targets) {
      // 패링으로 경직된 적에게는 2배 피해
      this.damageEnemy(e, w.dmg * (e.state === 'stun' ? 2 : 1), V(e.s.x - this.player.x, e.s.y - this.player.y).normalize(), w.knock);
    }
  }

  private useAlt() {
    const w = this.cs.weapon;
    this.altCd = w.altCd;
    if (test.cur) test.cur.parries++;
    if (w.alt === 'parry') this.parryT = this.cs.parryWindow;
    else if (w.alt === 'aim') this.aimT = P.aimCharge;
    else this.push();
  }

  /** 밀치기: 앞쪽 적을 세게 밀어내고, 공격하려던 적은 공격이 끊긴다 */
  private push() {
    this.swingT = 0.15;
    const ang = this.aim.angle();
    this.fx.fillStyle(0xffffff, 0.35);
    this.fx.slice(this.player.x, this.player.y, P.pushRange, ang - P.pushArc, ang + P.pushArc).fillPath();
    for (const e of this.enemiesInArc(P.pushRange, P.pushArc)) {
      if (e.state === 'windup' || e.state === 'attack') {
        e.mark?.destroy();
        e.mark = undefined;
        e.state = 'recover';
        e.t = 0.7;
      }
      this.damageEnemy(e, 0, V(e.s.x - this.player.x, e.s.y - this.player.y).normalize(), P.pushKnock);
      e.knockT = 0.18;
    }
  }

  private fire(dmg: number, speed: number, pierce: boolean) {
    this.attackCd = this.cs.weapon.cd;
    if (test.cur) test.cur.shots++;
    const tipX = this.player.x + this.aim.x * 13, tipY = this.player.y + 1 + this.aim.y * 11;
    const b = this.physics.add.image(tipX, tipY, 'bullet').setRotation(this.aim.angle()).setDepth(6000);
    if (pierce) b.setScale(2, 1).setTint(0xff9060);
    b.body!.setSize(4, 4);
    b.setVelocity(this.aim.x * speed, this.aim.y * speed);
    b.setData({ life: P.bulletLife, dmg, pierce, hit: [] as Enemy[] });
    this.physics.add.collider(b, this.walls, () => this.bulletEnd(b));
    this.bullets.push(b);
    const m = this.add.image(tipX, tipY, 'muzzle').setDepth(6001).setScale(pierce ? 1.6 : 1);
    this.tweens.add({ targets: m, alpha: 0, scale: pierce ? 2.5 : 1.6, duration: 70, onComplete: () => m.destroy() });
  }

  private updateBullets(dt: number) {
    for (const b of [...this.bullets]) {
      const life = b.getData('life') - dt;
      b.setData('life', life);
      if (life <= 0) { this.bulletEnd(b); continue; }
      const hit: Enemy[] = b.getData('hit');
      for (const e of this.enemies) {
        if (hit.includes(e)) continue;
        const r = e.k === KINDS.imp ? 7 : 10;
        if (Phaser.Math.Distance.Between(b.x, b.y, e.s.x, e.s.y) > r) continue;
        const dir = (b.body!.velocity as V2).clone().normalize();
        hit.push(e);
        if (test.cur) test.cur.shotHits++;
        // 패링으로 경직된 적에게는 2배 피해
        this.damageEnemy(e, b.getData('dmg') * (e.state === 'stun' ? 2 : 1), dir, this.cs.weapon.knock);
        if (!b.getData('pierce')) { this.bulletEnd(b); break; }
      }
    }
  }

  private bulletEnd(b: Phaser.Physics.Arcade.Image) {
    if (!b.active) return;
    const i = this.bullets.indexOf(b);
    if (i >= 0) this.bullets.splice(i, 1);
    const sp = this.add.image(b.x, b.y, 'bit').setTint(0xffe680).setDepth(6000);
    this.tweens.add({ targets: sp, alpha: 0, scale: 2, duration: 100, onComplete: () => sp.destroy() });
    b.destroy();
  }

  private puff(x: number, y: number) {
    for (let i = 0; i < 4; i++) {
      const d = this.add.image(x + (Math.random() - 0.5) * 8, y, 'dust').setAlpha(0.8).setDepth(y - 1);
      this.tweens.add({ targets: d, y: y - 4 - Math.random() * 4, x: d.x + (Math.random() - 0.5) * 8, alpha: 0, duration: 300, onComplete: () => d.destroy() });
    }
  }

  private damageEnemy(e: Enemy, dmg: number, dir: V2, knock: number) {
    e.flashT = 0.1;
    if (e.k === KINDS.dummy) {
      if (dmg > 0) this.floatText(e.s.x, e.s.y - 12, String(dmg));
      return;
    }
    e.hp -= dmg;
    e.knockT = 0.1;
    e.s.setVelocity(dir.x * knock, dir.y * knock);
    if (e.hp <= 0) this.killEnemy(e);
  }

  private floatText(x: number, y: number, text: string) {
    const t = this.add.text(x, y, text, { fontFamily: 'monospace', fontSize: '8px', color: '#ffe680' }).setOrigin(0.5).setDepth(7000).setResolution(8);
    this.tweens.add({ targets: t, y: y - 10, alpha: 0, duration: 500, onComplete: () => t.destroy() });
  }

  private killEnemy(e: Enemy) {
    for (let i = 0; i < 10; i++) {
      const b = this.add.image(e.s.x, e.s.y, 'bit').setTint(i % 2 ? 0x9b4dff : 0x3a2a52).setDepth(e.s.y);
      const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 14;
      this.tweens.add({ targets: b, x: e.s.x + Math.cos(a) * r, y: e.s.y + Math.sin(a) * r, alpha: 0, duration: 350, onComplete: () => b.destroy() });
    }
    e.mark?.destroy();
    e.s.destroy();
    this.enemies.splice(this.enemies.indexOf(e), 1);
    hud.setLeft(this.enemies.length);
    if (this.enemies.length === 0) this.openDoor();
  }

  private openDoor() {
    this.doorOpen = true;
    if (test.cur) test.cur.roomTimes.push(Math.round(this.roomTime * 10) / 10);
    for (const d of this.doorTiles) d.setTexture('door_open');
    for (const b of this.doorBlock) b.destroy();
    hud.toast('방을 정리했다. 위쪽 문이 열렸다.');
  }

  // ───────────── 적 ─────────────
  private updateEnemy(e: Enemy, dt: number) {
    const s = e.s, k = e.k;
    e.flashT -= dt;
    if (k === KINDS.dummy) {
      s.setTintMode(e.flashT > 0 ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
      if (e.flashT > 0) s.setTint(0xffffff); else s.clearTint();
      s.setDepth(s.y);
      return;
    }
    const toP = V(this.player.x - s.x, this.player.y - s.y);
    const dist = toP.length();
    e.t -= dt;

    if (e.knockT > 0) {
      e.knockT -= dt;
      if (e.knockT <= 0 && e.state !== 'attack') s.setVelocity(0, 0);
    } else if (e.state === 'chase') {
      if (this.dead) s.setVelocity(0, 0);
      else {
        const v = toP.clone().normalize().scale(k.speed);
        s.setVelocity(v.x, v.y);
        if (dist < k.range && e.t <= 0) {
          e.state = 'windup';
          e.t = k.windup;
          e.dir = toP.clone().normalize();
          s.setVelocity(0, 0);
          e.mark = this.add.image(s.x, s.y - s.height / 2 - 6, 'alert').setDepth(5000);
        }
      }
    } else if (e.state === 'windup') {
      s.setVelocity(0, 0);
      this.drawTelegraph(e, 1 - e.t / k.windup);
      e.mark?.setPosition(s.x, s.y - s.height / 2 - 6);
      if (e.t <= 0) {
        e.mark?.destroy();
        e.mark = undefined;
        e.state = 'attack';
        e.t = k.attack;
        e.hitDone = false;
        if (k === KINDS.imp) s.setVelocity(e.dir.x * 240, e.dir.y * 240);
        else this.bruteSlam(e);
      }
    } else if (e.state === 'attack') {
      if (k === KINDS.imp && !e.hitDone && dist < 11) {
        e.hitDone = true;
        this.incoming(e);
      }
      if (e.t <= 0) {
        e.state = 'recover';
        e.t = k.recover;
        s.setVelocity(0, 0);
      }
    } else if (e.state === 'recover') {
      if (e.t <= 0) e.state = 'chase';
    } else if (e.state === 'stun') {
      if (e.knockT <= 0) s.setVelocity(0, 0);
      // 머리 위에서 도는 별
      const a = this.time.now / 150;
      this.fx.fillStyle(0xffe680, 1);
      for (let i = 0; i < 3; i++) {
        const aa = a + (i * Math.PI * 2) / 3;
        this.fx.fillRect(Math.round(s.x + Math.cos(aa) * 6) - 1, Math.round(s.y - s.height / 2 - 3 + Math.sin(aa) * 2) - 1, 2, 2);
      }
      if (e.t <= 0) {
        e.state = 'chase';
        e.t = 0.3;
      }
    }

    // 모습
    if (e.flashT > 0 || (e.state === 'windup' && Math.floor(e.t * 14) % 2 === 0)) s.setTintMode(Phaser.TintModes.FILL).setTint(e.flashT > 0 ? 0xffffff : 0xff6060);
    else if (e.state === 'stun') s.setTintMode(Phaser.TintModes.MULTIPLY).setTint(0x9999bb);
    else s.setTintMode(Phaser.TintModes.MULTIPLY).clearTint();
    if (e.state === 'chase' && Math.abs(toP.x) > 1) s.setFlipX(toP.x < 0);
    s.setDepth(s.y);
  }

  /** 공격 예고: 잡귀는 돌진 경로, 덩치는 내려칠 범위 */
  private drawTelegraph(e: Enemy, p: number) {
    const s = e.s;
    this.fx.fillStyle(0xff3030, 0.15 + 0.3 * p);
    const ang = e.dir.angle();
    if (e.k === KINDS.imp) {
      const len = 240 * e.k.attack, w = 3;
      const nx = -Math.sin(ang) * w, ny = Math.cos(ang) * w;
      const ex = s.x + e.dir.x * len, ey = s.y + e.dir.y * len;
      this.fx.fillTriangle(s.x + nx, s.y + ny, s.x - nx, s.y - ny, ex + nx, ey + ny);
      this.fx.fillTriangle(s.x - nx, s.y - ny, ex - nx, ey - ny, ex + nx, ey + ny);
    } else {
      this.fx.slice(s.x, s.y + 4, 34, ang - 0.9, ang + 0.9);
      this.fx.fillPath();
    }
  }

  private bruteSlam(e: Enemy) {
    const ring = this.add.circle(e.s.x + e.dir.x * 18, e.s.y + 4 + e.dir.y * 18, 4).setStrokeStyle(2, 0xffcc88).setDepth(e.s.y + 1);
    this.tweens.add({ targets: ring, scale: 5, alpha: 0, duration: 250, onComplete: () => ring.destroy() });
    const d = V(this.player.x - e.s.x, this.player.y - (e.s.y + 4));
    if (d.length() < 36 && Math.abs(Phaser.Math.Angle.Wrap(d.angle() - e.dir.angle())) < 0.95) this.incoming(e);
  }

  /** 적의 공격이 플레이어에게 닿았다 → 패링 / 막기 / 회피 / 피격 판정 */
  private incoming(e: Enemy) {
    if (this.dead) return;
    if (this.parryT > 0) return this.parrySuccess(e);
    if (this.guardT > 0) return this.guardBlock(e);
    if (this.rollT > 0.03) {
      if (test.cur) test.cur.rollDodges++;
      return; // 구르기 무적
    }
    if (this.invuln > 0) return;
    this.hp -= e.k.dmg;
    this.lastHitBy = e.k.label;
    if (test.cur) test.cur.hitsTaken[e.k.label] = (test.cur.hitsTaken[e.k.label] ?? 0) + 1;
    hud.setHp(this.hp, this.cs.maxHp);
    this.invuln = P.hurtInvuln;
    this.aimT = 0; // 맞으면 정조준이 끊긴다
    if (this.cs.coward) this.slowT = 1;
    this.cameras.main.flash(80, 120, 0, 0);
    const away = V(this.player.x - e.s.x, this.player.y - e.s.y).normalize().scale(160);
    this.player.setVelocity(away.x, away.y);
    if (this.hp <= 0) this.die();
  }

  /** 적을 경직시키고 밀어낸다 (패링 성공, 막기 공통) */
  private stunEnemy(e: Enemy) {
    e.state = 'stun';
    e.t = e.k.stun;
    e.mark?.destroy();
    e.mark = undefined;
    const away = V(e.s.x - this.player.x, e.s.y - this.player.y).normalize();
    e.knockT = 0.12;
    e.s.setVelocity(away.x * 170, away.y * 170);
  }

  private parrySuccess(e: Enemy) {
    this.parryT = 0;
    this.parryMiss = 0;
    this.guardT = P.guardTime; // 이제 잠깐 동안 모든 공격을 막는다
    if (test.cur) test.cur.parrySuccess++;
    this.stunEnemy(e);
    this.spark(e, 2);
    this.cameras.main.flash(50, 255, 255, 255);
    hud.toast('패링!');
    // 아주 잠깐 멈춰서 손맛을 준다
    this.hitstop = 0.09;
    this.physics.pause();
  }

  private guardBlock(e: Enemy) {
    if (test.cur) test.cur.guardBlocks++;
    this.stunEnemy(e);
    this.spark(e, 1.3);
  }

  private spark(e: Enemy, scale: number) {
    const sp = this.add.image((e.s.x + this.player.x) / 2, (e.s.y + this.player.y) / 2 - 4, 'spark').setDepth(6000).setScale(0.5);
    this.tweens.add({ targets: sp, scale, alpha: 0, angle: 45, duration: 220, onComplete: () => sp.destroy() });
  }

  private die() {
    this.dead = true;
    this.player.setVelocity(0, 0).setAngle(90).setTint(0x888888);
    this.weaponImg.setVisible(false);
    if (test.on) return this.endTestRun('death', this.lastHitBy);
    hud.showDeath(this.room);
  }

  // ───────────── 자동 테스트용 검사 ─────────────
  private checkBugs() {
    const p = this.player;
    if (p.x < 0 || p.x > COLS * T || p.y < 0 || p.y > OY * 2 + ROWS * T) {
      test.bug(`플레이어가 방 밖으로 나감 (방 ${this.room})`);
      return this.endTestRun('timeout');
    }
    for (const e of this.enemies) {
      const c = (e.s.body as Phaser.Physics.Arcade.Body).center;
      e.inWallT = this.isWall(c.x, c.y) ? e.inWallT + 1 / 60 : 0;
      if (e.inWallT > 1) test.bug(`적(${e.k.label})이 1초 넘게 벽 안에 끼임 (방 ${this.room})`);
    }
    if (!this.doorOpen && this.roomTime > test.roomTimeout) {
      test.bug(`방 ${this.room}을 ${test.roomTimeout}초 안에 못 끝냄 (남은 적 ${this.enemies.length})`);
      this.endTestRun('timeout');
    }
  }

  private endTestRun(result: 'death' | 'timeout' | 'cleared', cause?: string) {
    if (this.dead && result !== 'death') return;
    this.dead = true;
    if (test.endRun(result, cause)) this.restartRun();
  }

  restartRun() {
    hud.hideOverlay();
    if (test.on) {
      test.newRun();
      return void this.scene.restart({ room: 1 });
    }
    this.scene.restart({ room: 0 }); // 거점으로
  }
}

