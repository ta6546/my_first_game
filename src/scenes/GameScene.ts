import Phaser from 'phaser';
import { makeArt } from '../art';
import { Bot, BOT_NAMES, type BotKind, type Input, type View } from '../bot';
import { type Character, current, describe, JOBS, statsOf, type Stats } from '../character';
import { BOSS_ROOM, FLOOR_ROOMS, resetRun, type Reward, rollRewards, run, WEAPON_ICON } from '../run';
import { sfx, toggleMute } from '../sfx';
import { openCreator } from '../creator';
import { hud } from '../hud';
import { test } from '../test';

const T = 16; // 타일 크기
const COLS = 40, ROWS = 22;
const OY = 4; // 640x360 화면에 352px 방을 가운데 놓기 위한 여백
const DOOR_X = 20 * T;
const HUB = { c0: 9, c1: 30, r1: 12 }; // 거점은 이 범위만 바닥

// 보이는 범위 (시험용, V 키로 바꾼다). 캔버스는 1920x1080, 타일 16 = 화면 도트 48px 기준.
// zoom 6 → 가로 20칸, 4.5 → 27칸, 3 → 40칸
const VIEWS = [
  { name: '960×540', zoom: 6 },
  { name: '1280×720', zoom: 4.5 },
  { name: '1920×1080', zoom: 3 },
];
let viewIdx = Math.min(VIEWS.length - 1, Math.max(0, Number(localStorage.getItem('view') ?? 0) || 0));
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
  name: 'imp' | 'brute' | 'dummy' | 'boss'; label: string; tex: string; hp: number; speed: number; range: number;
  windup: number; attack: number; recover: number; stun: number; dmg: number;
}
const KINDS: Record<Kind['name'], Kind> = {
  // 잡귀: 멈칫한 뒤 직선으로 돌진
  imp: { name: 'imp', label: '잡귀', tex: 'imp', hp: 2, speed: 52, range: 48, windup: 0.45, attack: 0.2, recover: 0.6, stun: 1.2, dmg: 1 },
  // 덩치: 빨간 영역을 보여 준 뒤 앞쪽을 내려침
  brute: { name: 'brute', label: '덩치', tex: 'brute', hp: 6, speed: 30, range: 30, windup: 0.75, attack: 0.15, recover: 0.9, stun: 1.6, dmg: 2 },
  // 거점의 허수아비: 맞기만 한다
  // 문지기: 1층 보스. 내려찍기, 돌진(벽에 부딪히면 기절), 충격파. 체력이 절반이 되면 분노
  boss: { name: 'boss', label: '문지기', tex: 'boss', hp: 40, speed: 34, range: 0, windup: 0.8, attack: 0.2, recover: 0.7, stun: 1.2, dmg: 2 },
  dummy: { name: 'dummy', label: '허수아비', tex: 'dummy', hp: Infinity, speed: 0, range: 0, windup: 0, attack: 0, recover: 0, stun: 0.6, dmg: 0 },
};

interface Enemy {
  s: Phaser.Physics.Arcade.Sprite;
  k: Kind;
  hp: number;
  state: 'spawn' | 'chase' | 'windup' | 'attack' | 'recover' | 'stun';
  move?: 'slam' | 'charge' | 'ring'; // 보스가 고른 공격
  phase2?: boolean;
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
  private doorCols: number[][] = []; // 문마다 [열, 열]
  private rewards: Reward[] = [];
  private botDoor = 0;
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
  private lungeT = 0; // 휘두를 때 앞으로 한 발짝
  private walkT = 0;
  private look = V();
  private rollT = 0; private rollCd = 0; private rollDir = V();
  private invuln = 0; private slowT = 0;
  private hitstop = 0;
  private dead = false;
  private ghostT = 0;
  private lastHitBy = '';

  // 입력
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private buf = { attack: 0, alt: 0, roll: 0 }; // 입력 예약: 누른 뒤 잠깐 기억했다가 가능해지면 바로 실행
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
    if (this.room === 0) resetRun();
    this.char = test.on ? { job: test.job, age: 'mid', traits: [] } : current;
    this.calcStats();
    this.hp = Math.min(data.hp ?? this.cs.maxHp, this.cs.maxHp);
    this.doorCols = this.room === 0 || this.room >= FLOOR_ROOMS ? [[19, 20]] : [[11, 12], [27, 28]];
    this.botDoor = Math.floor(Math.random() * this.doorCols.length);
    Object.assign(this, {
      enemies: [], bullets: [], rewards: [], buf: { attack: 0, alt: 0, roll: 0 }, lungeT: 0, look: V(), doorTiles: [], doorBlock: [], doorOpen: false, dead: false, roomTime: 0, board: undefined,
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
    else {
      this.spawnEnemies();
      this.placeDoorSigns();
    }
    this.setBot(botKind);
    this.refreshChar();

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,K,SPACE,T,R,B,F,M') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-J', () => (this.buf.attack = 0.15));
    kb.on('keydown-K', () => (this.buf.alt = 0.15));
    kb.on('keydown-SPACE', () => (this.buf.roll = 0.15));
    kb.on('keydown-V', () => {
      viewIdx = (viewIdx + 1) % VIEWS.length;
      localStorage.setItem('view', String(viewIdx));
      this.applyView();
      hud.toast(`보이는 범위 ${VIEWS[viewIdx].name}`);
    });
    kb.on('keydown-M', () => hud.toast(toggleMute() ? '소리 꺼짐' : '소리 켜짐'));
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
      if (p.rightButtonDown()) this.buf.alt = 0.15;
      else if (p.leftButtonDown()) this.buf.attack = 0.15;
    });

    hud.setRoom(this.room, this.room === BOSS_ROOM);
    hud.setLeft(this.hub ? -1 : this.enemies.length);
    hud.setBoss(null);
    hud.setPrompt(null);
    hud.onRestart = () => this.restartRun();
    (window as unknown as { scene: GameScene }).scene = this;
  }

  /** 보이는 범위에 맞춰 카메라 배율과 경계를 정한다. 방이 화면보다 작으면 가운데에 둔다 */
  private applyView() {
    const cam = this.cameras.main, z = VIEWS[viewIdx].zoom;
    const vw = this.scale.width / z, vh = this.scale.height / z;
    const b = this.hub
      ? { x: (HUB.c0 - 1) * T, y: 0, w: (HUB.c1 - HUB.c0 + 3) * T, h: OY + (HUB.r1 + 2) * T }
      : { x: 0, y: 0, w: COLS * T, h: OY * 2 + ROWS * T };
    if (b.w < vw) { b.x -= (vw - b.w) / 2; b.w = vw; }
    if (b.h < vh) { b.y -= (vh - b.h) / 2; b.h = vh; }
    cam.setZoom(z).setBounds(b.x, b.y, b.w, b.h);
  }

  /** 캐릭터가 바뀌면 능력치, 체력, 무기 모습을 다시 맞춘다 */
  private calcStats() {
    if (this.hub) this.char = current;
    const c = this.char;
    this.cs = statsOf({ ...c, traits: [...c.traits, ...run.traits] }, run.weapon ?? undefined);
    this.cs.maxHp += run.maxHp;
  }

  private get weaponId() {
    return run.weapon ?? JOBS[this.char.job].weapon;
  }

  private refreshChar() {
    if (this.hub) {
      this.calcStats();
      this.hp = this.cs.maxHp;
    }
    const tex = WEAPON_ICON[this.weaponId];
    this.weaponImg.setTexture(tex).setOrigin(tex === 'gun' ? 0.2 : 0.15, 0.4);
    hud.setHp(this.hp, this.cs.maxHp);
    hud.setChar(`${describe({ ...this.char, traits: [...this.char.traits, ...run.traits] })} · ${this.cs.weapon.name}`);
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
    const count = this.hub || this.room === BOSS_ROOM ? 0 : Phaser.Math.Between(3, 6);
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
        if (r === 0 && this.doorCols.flat().includes(c)) {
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
    if (r === 0 && this.doorCols.flat().includes(c)) return !this.doorOpen;
    return this.grid[r]?.[c] !== 0;
  }

  private spawnEnemies() {
    sfx('spawn');
    if (this.room === BOSS_ROOM) return void this.spawnOne(KINDS.boss, DOOR_X, OY + 8 * T, 0.3);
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
      this.spawnOne(kind, x, y, i * 0.12);
    }
  }

  /** 적 하나가 바닥의 균열에서 기어 나온다 (나오는 동안은 공격도, 피격도 없음) */
  private spawnOne(kind: Kind, x: number, y: number, delay: number) {
    const s = this.physics.add.sprite(x, y, kind.tex).setAlpha(0);
    if (kind === KINDS.boss) s.body!.setSize(16, 8).setOffset(4, 11);
    else if (kind === KINDS.brute) s.body!.setSize(12, 6).setOffset(4, 10);
    else s.body!.setSize(8, 5).setOffset(2, 6);
    this.physics.add.collider(s, this.walls);
    for (const o of this.enemies) if (o.k !== KINDS.dummy) this.physics.add.collider(s, o.s);
    this.enemies.push({ s, k: kind, hp: kind.hp, state: 'spawn', t: delay + 0.6, dir: V(), hitDone: false, knockT: 0, flashT: 0, inWallT: 0 });
  }

  private updateSpawn(e: Enemy) {
    const s = e.s, p = Math.max(0, Math.min(1, 1 - e.t / 0.6));
    // 바닥의 보라색 균열
    const w = (e.k === KINDS.boss ? 14 : 7) * Math.min(1, (1 - e.t / 0.6) * 2 + 0.6);
    const by = s.y + s.height / 2 - 1;
    this.fx.lineStyle(2, 0xb45cff, 1 - p * 0.5);
    this.fx.beginPath();
    this.fx.moveTo(s.x - w, by);
    this.fx.lineTo(s.x - w / 3, by - 2);
    this.fx.lineTo(s.x + w / 3, by + 1);
    this.fx.lineTo(s.x + w, by - 1);
    this.fx.strokePath();
    s.setAlpha(p).setDepth(s.y).setVelocity(0, 0);
    if (e.t <= 0) {
      e.state = 'chase';
      e.t = 0.3 + Math.random() * 0.4;
    }
  }

  /** 문 위에 보상 아이콘을 건다 */
  private placeDoorSigns() {
    if (this.room < FLOOR_ROOMS) this.rewards = rollRewards(this.weaponId, [...this.char.traits, ...run.traits]);
    this.doorCols.forEach(([c], i) => {
      const x = (c + 1) * T, y = OY + T / 2;
      const key = this.room === FLOOR_ROOMS ? 'alert' : this.room === BOSS_ROOM ? 'star' : this.rewards[i].icon;
      this.add.image(x, y, key).setDepth(5000).setAlpha(0.6);
    });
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
    if (!this.hub && !this.dead) run.time += dt;
    if (test.cur) test.cur.gameTime += dt;
    for (const k of ['attack', 'alt', 'roll'] as const) this.buf[k] -= dt;
    this.fx.clear();
    if (!this.dead) this.updatePlayer(dt, this.bot && !this.hub ? this.bot.think(this.view(), dt) : this.humanInput());
    this.updateBullets(dt);
    for (const e of [...this.enemies]) this.updateEnemy(e, dt);
    this.player.setDepth(this.player.body!.bottom); // 발 위치로 앞뒤를 정한다
    // 카메라가 조준 방향을 살짝 앞서 본다
    this.look.lerp(V(this.aim.x * 16, this.aim.y * 10), 0.08);
    this.cameras.main.setFollowOffset(-this.look.x, -this.look.y);
    if (test.on) this.checkBugs();
    if (this.hub) this.hubPrompt();
    else this.roomPrompt();

    // 열린 문 칸에 들어서야 다음으로 (거점에서는 탑 1번 방)
    if (!this.doorOpen || this.dead || this.player.y >= OY + 10) return;
    const i = this.doorCols.findIndex(([c]) => Math.abs(this.player.x - (c + 1) * T) < T);
    if (i < 0) return;
    if (this.hub) return void this.scene.restart({ room: 1 });
    if (this.room === BOSS_ROOM) return this.clearFloor();
    if (test.cur) test.cur.room = this.room + 1;
    let hp = this.hp + (this.cs.unlucky && Math.random() < 0.5 ? 0 : this.cs.roomHeal);
    const r = this.rewards[i];
    if (r) {
      if (r.id === 'heal') hp += 3;
      if (r.id === 'maxhp') { run.maxHp++; hp++; }
      if (r.id === 'weapon') run.weapon = r.weapon!;
      if (r.id === 'trait') { run.traits.push(r.trait!); if (r.trait === 'tough') hp++; }
      hud.toast(`${r.name} 획득: ${r.desc}`);
      sfx('reward');
    }
    this.scene.restart({ room: this.room + 1, hp });
  }

  private roomPrompt() {
    const p = this.player;
    if (!this.doorOpen || p.y > OY + 3 * T) return hud.setPrompt(null);
    const i = this.doorCols.findIndex(([c]) => Math.abs(p.x - (c + 1) * T) < 2 * T);
    if (i < 0) return hud.setPrompt(null);
    const r = this.rewards[i];
    hud.setPrompt(r ? `${r.name}: ${r.desc}` : this.room === BOSS_ROOM ? '1층 돌파!' : '이 너머에 무언가 큰 것이 있다 (보스)');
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
    // 공격은 누르고 있으면 계속 나간다
    const hold = this.keys.J.isDown || (this.usingMouse && this.input.activePointer.leftButtonDown());
    return { mv, aim, attack: this.buf.attack > 0 || hold, alt: this.buf.alt > 0, roll: this.buf.roll > 0 };
  }

  private busy() {
    return this.parryT > 0 || this.guardT > 0 || this.parryMiss > 0 || this.aimT > 0;
  }

  private view(): View {
    return {
      px: this.player.x, py: this.player.y,
      enemies: this.enemies.filter((e) => e.k !== KINDS.dummy && e.state !== 'spawn')
        .map((e) => ({ x: e.s.x, y: e.s.y, state: e.state, t: e.t, dir: e.dir, kind: e.k.name as 'imp' | 'brute' | 'boss', move: e.move })),
      alt: this.cs.weapon.alt,
      altReady: this.altCd <= 0 && this.rollT <= 0 && !this.busy(),
      melee: this.cs.weapon.type === 'melee',
      range: this.cs.weapon.range,
      doorOpen: this.doorOpen, doorX: (this.doorCols[this.botDoor][0] + 1) * T, doorY: OY,
    };
  }

  private updatePlayer(dt: number, inp: Input) {
    const mv = inp.mv;
    const w = this.cs.weapon;
    if (mv.lengthSq() > 0) this.moveDir.copy(mv);
    if (inp.aim && inp.aim.lengthSq() > 1e-6) this.aim.copy(inp.aim).normalize();

    this.attackCd -= dt; this.altCd -= dt; this.rollCd -= dt; this.invuln -= dt; this.slowT -= dt; this.swingT -= dt; this.lungeT -= dt;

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
      this.buf.roll = 0;
      sfx('roll');
      if (test.cur) test.cur.rolls++;
    }
    if (inp.alt && this.altCd <= 0 && this.rollT <= 0 && !busy) {
      this.buf.alt = 0;
      this.useAlt();
    }
    if (inp.attack && this.attackCd <= 0 && this.rollT <= 0 && !this.busy()) {
      this.buf.attack = 0;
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
    else if (this.lungeT > 0) body.setVelocity(this.aim.x * 120, this.aim.y * 120);
    else {
      const sp = P.speed * (this.slowT > 0 ? 0.6 : 1);
      body.setVelocity(mv.x * sp, mv.y * sp);
    }

    // 구르기: 구르는 방향으로 한 바퀴(360도) 회전
    if (this.rollT > 0) {
      const t = 1 - this.rollT / P.rollTime;
      this.player.setFlipX(this.rollDir.x < 0).setAngle(t * 360 * (this.rollDir.x < 0 ? -1 : 1));
    } else {
      // 걸을 때 몸이 좌우로 살짝 흔들린다
      if (mv.lengthSq() > 0 && !rooted) this.walkT += dt;
      else this.walkT = 0;
      this.player.setFlipX(this.aim.x < 0).setAngle(Math.sin(this.walkT * 22) * 6);
    }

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
      if (e.state === 'spawn') continue;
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
      if (e.state === 'spawn') return false;
      const d = V(e.s.x - this.player.x, e.s.y - this.player.y);
      return d.length() <= range + 4 && Math.abs(Phaser.Math.Angle.Wrap(d.angle() - ang)) <= arc;
    });
  }

  private melee() {
    const w = this.cs.weapon;
    this.attackCd = w.cd;
    this.swingT = 0.15;
    this.lungeT = 0.07;
    sfx('swing');
    if (test.cur) test.cur.shots++;
    const slash = this.add.image(this.player.x, this.player.y, 'slash').setOrigin(4 / 34, 0.5).setRotation(this.aim.angle())
      .setScale(w.range / 28).setDepth(this.player.y + 20);
    this.tweens.add({ targets: slash, alpha: 0, duration: 130, onComplete: () => slash.destroy() });
    const targets = this.enemiesInArc(w.range, w.arc);
    if (targets.length) {
      if (test.cur) test.cur.shotHits++;
      this.freeze(0.035);
      sfx('hit');
    }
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
    this.cameras.main.shake(50, 0.003);
    sfx('push');
    for (const e of this.enemiesInArc(P.pushRange, P.pushArc)) {
      if (e.k !== KINDS.boss && (e.state === 'windup' || e.state === 'attack')) {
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
    this.cameras.main.shake(pierce ? 80 : 30, pierce ? 0.004 : 0.0015);
    sfx(pierce ? 'bigShot' : 'shoot');
  }

  private updateBullets(dt: number) {
    for (const b of [...this.bullets]) {
      const life = b.getData('life') - dt;
      b.setData('life', life);
      if (life <= 0) { this.bulletEnd(b); continue; }
      const hit: Enemy[] = b.getData('hit');
      for (const e of this.enemies) {
        if (hit.includes(e) || e.state === 'spawn') continue;
        const r = e.k === KINDS.imp ? 7 : e.k === KINDS.boss ? 13 : 10;
        if (Phaser.Math.Distance.Between(b.x, b.y, e.s.x, e.s.y) > r) continue;
        const dir = (b.body!.velocity as V2).clone().normalize();
        hit.push(e);
        sfx('hit');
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
    // 맞으면 찌그러졌다 돌아온다
    this.tweens.killTweensOf(e.s);
    e.s.setScale(1.25, 0.8);
    this.tweens.add({ targets: e.s, scaleX: 1, scaleY: 1, duration: 120 });
    if (e.k === KINDS.dummy) {
      if (dmg > 0) this.floatText(e.s.x, e.s.y - 12, String(dmg));
      return;
    }
    e.hp -= dmg;
    if (e.k === KINDS.boss) {
      // 보스는 거의 밀리지 않고, 돌진 중에는 전혀 밀리지 않는다
      if (e.state !== 'attack') e.s.setVelocity(dir.x * knock * 0.15, dir.y * knock * 0.15);
      hud.setBoss(e.k.label, e.hp / e.k.hp);
    } else {
      e.knockT = 0.1;
      e.s.setVelocity(dir.x * knock, dir.y * knock);
    }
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
    run.kills++;
    sfx('kill');
    this.cameras.main.shake(40, 0.002);
    this.freeze(0.05);
    if (e.k === KINDS.boss) {
      hud.setBoss(null);
      hud.toast('문지기를 쓰러뜨렸다!');
      this.cameras.main.shake(400, 0.012);
      this.freeze(0.35);
      // 남은 졸개들도 함께 사라진다
      for (const o of [...this.enemies]) this.killEnemy(o);
      if (test.on) return this.endTestRun('cleared');
    }
    hud.setLeft(this.enemies.length);
    if (this.enemies.length === 0) this.openDoor();
  }

  private openDoor() {
    if (this.doorOpen) return;
    this.doorOpen = true;
    if (test.cur) test.cur.roomTimes.push(Math.round(this.roomTime * 10) / 10);
    for (const d of this.doorTiles) d.setTexture('door_open');
    for (const b of this.doorBlock) b.destroy();
    sfx('door');
    hud.toast(this.rewards.length ? '방을 정리했다. 위쪽 문 중 하나를 고르자.' : '방을 정리했다. 위쪽 문이 열렸다.');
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
    if (e.state === 'spawn') return this.updateSpawn(e);
    if (k === KINDS.boss) {
      this.updateBoss(e, dt, toP, dist);
      return this.enemyLook(e, toP);
    }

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
          sfx('warn');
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
      this.drawStars(s);
      if (e.t <= 0) {
        e.state = 'chase';
        e.t = 0.3;
      }
    }

    this.enemyLook(e, toP);
  }

  private drawStars(s: Phaser.Physics.Arcade.Sprite) {
    const a = this.time.now / 150;
    this.fx.fillStyle(0xffe680, 1);
    for (let i = 0; i < 3; i++) {
      const aa = a + (i * Math.PI * 2) / 3;
      this.fx.fillRect(Math.round(s.x + Math.cos(aa) * 6) - 1, Math.round(s.y - s.height / 2 - 3 + Math.sin(aa) * 2) - 1, 2, 2);
    }
  }

  private enemyLook(e: Enemy, toP: V2) {
    const s = e.s;
    if (e.flashT > 0 || (e.state === 'windup' && Math.floor(e.t * 14) % 2 === 0)) s.setTintMode(Phaser.TintModes.FILL).setTint(e.flashT > 0 ? 0xffffff : 0xff6060);
    else if (e.state === 'stun') s.setTintMode(Phaser.TintModes.MULTIPLY).setTint(0x9999bb);
    else s.setTintMode(Phaser.TintModes.MULTIPLY).clearTint();
    if (e.state === 'chase' && Math.abs(toP.x) > 1) s.setFlipX(toP.x < 0);
    s.setDepth(s.y);
  }

  // ───────────── 보스: 문지기 ─────────────
  private updateBoss(e: Enemy, dt: number, toP: V2, dist: number) {
    const s = e.s, k = e.k;
    const fast = e.phase2 ? 0.75 : 1; // 분노하면 빨라진다
    if (e.knockT > 0) e.knockT -= dt;
    if (!e.phase2 && e.hp <= k.hp / 2) {
      e.phase2 = true;
      hud.toast('문지기가 분노했다! 균열에서 졸개가 나온다');
      this.cameras.main.shake(250, 0.01);
      sfx('slam');
      for (const dx of [-70, 70]) this.spawnOne(KINDS.imp, Phaser.Math.Clamp(s.x + dx, 3 * T, (COLS - 3) * T), Phaser.Math.Clamp(s.y, 3 * T, (ROWS - 3) * T), 0.2);
    }
    if (e.state === 'chase') {
      if (this.dead) return void s.setVelocity(0, 0);
      const v = toP.clone().normalize().scale(k.speed);
      s.setVelocity(v.x, v.y);
      if (e.t <= 0) {
        e.move = dist < 55 ? (Math.random() < 0.7 ? 'slam' : 'ring') : Math.random() < 0.6 ? 'charge' : 'ring';
        e.state = 'windup';
        e.t = { slam: 0.8, charge: 0.8, ring: 1.0 }[e.move] * fast;
        e.dir = toP.clone().normalize();
        s.setVelocity(0, 0);
        e.mark = this.add.image(s.x, s.y - s.height / 2 - 6, 'alert').setDepth(5000);
        sfx('warn');
      }
    } else if (e.state === 'windup') {
      s.setVelocity(0, 0);
      if (e.move === 'charge' && e.t > 0.3) e.dir = toP.clone().normalize(); // 돌진 직전까지 방향을 맞춘다
      this.drawBossTelegraph(e, 1 - e.t / ({ slam: 0.8, charge: 0.8, ring: 1.0 }[e.move!] * fast));
      e.mark?.setPosition(s.x, s.y - s.height / 2 - 6);
      if (e.t <= 0) {
        e.mark?.destroy();
        e.mark = undefined;
        e.state = 'attack';
        e.hitDone = false;
        if (e.move === 'slam') {
          e.t = 0.2;
          this.bruteSlam(e, 48, 24, 1.1);
        } else if (e.move === 'charge') {
          e.t = 0.5;
          s.setVelocity(e.dir.x * 260, e.dir.y * 260);
        } else {
          e.t = 0.6;
          sfx('slam');
          this.cameras.main.shake(100, 0.005);
        }
      }
    } else if (e.state === 'attack') {
      if (e.move === 'charge') {
        if (!e.hitDone && dist < 16) {
          e.hitDone = true;
          this.incoming(e);
        }
        // 벽에 부딪히면 잠깐 기절한다 → 반격 기회
        const b = s.body as Phaser.Physics.Arcade.Body;
        if (b.blocked.up || b.blocked.down || b.blocked.left || b.blocked.right) {
          e.state = 'stun';
          e.t = 1.4;
          s.setVelocity(0, 0);
          this.cameras.main.shake(150, 0.008);
          sfx('slam');
          this.puff(s.x, s.y + 8);
          return;
        }
      } else if (e.move === 'ring') {
        // 바닥을 타고 퍼지는 충격파. 구르기로 넘거나 멀리 떨어져 있어야 한다
        const r = 14 + (1 - e.t / 0.6) * 120;
        this.fx.lineStyle(3, 0xc88cff, 0.9).strokeCircle(s.x, s.y + 6, r);
        this.fx.lineStyle(1, 0xffffff, 0.6).strokeCircle(s.x, s.y + 6, r - 2);
        if (!e.hitDone && Math.abs(Phaser.Math.Distance.Between(s.x, s.y + 6, this.player.x, this.player.y + 4) - r) < 7) {
          e.hitDone = true;
          this.incoming(e, 1);
        }
      }
      if (e.t <= 0) {
        e.state = 'recover';
        e.t = (e.move === 'slam' ? 0.7 : 0.5) * fast;
        s.setVelocity(0, 0);
      }
    } else if (e.state === 'recover') {
      s.setVelocity(0, 0);
      if (e.t <= 0) {
        e.state = 'chase';
        e.t = 0.7 * fast;
      }
    } else if (e.state === 'stun') {
      if (e.knockT <= 0) s.setVelocity(0, 0);
      this.drawStars(s);
      if (e.t <= 0) {
        e.state = 'chase';
        e.t = 0.4;
      }
    }
  }

  private drawBossTelegraph(e: Enemy, p: number) {
    const s = e.s, ang = e.dir.angle();
    this.fx.fillStyle(0xff3030, 0.15 + 0.3 * p);
    if (e.move === 'slam') {
      this.fx.slice(s.x, s.y + 4, 48, ang - 1.1, ang + 1.1);
      this.fx.fillPath();
    } else if (e.move === 'charge') {
      const len = 260 * 0.5, w = 7;
      const nx = -Math.sin(ang) * w, ny = Math.cos(ang) * w;
      const ex = s.x + e.dir.x * len, ey = s.y + e.dir.y * len;
      this.fx.fillTriangle(s.x + nx, s.y + ny, s.x - nx, s.y - ny, ex + nx, ey + ny);
      this.fx.fillTriangle(s.x - nx, s.y - ny, ex - nx, ey - ny, ex + nx, ey + ny);
    } else {
      // 충격파가 퍼질 범위를 미리 보여 준다
      this.fx.lineStyle(2, 0xff3030, 0.2 + 0.5 * p).strokeCircle(s.x, s.y + 6, 14 + p * 120);
    }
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

  private bruteSlam(e: Enemy, range = 36, reach = 18, arc = 0.95) {
    this.cameras.main.shake(90, 0.006);
    sfx('slam');
    const ring = this.add.circle(e.s.x + e.dir.x * reach, e.s.y + 4 + e.dir.y * reach, 4).setStrokeStyle(2, 0xffcc88).setDepth(e.s.y + 1);
    this.tweens.add({ targets: ring, scale: 5, alpha: 0, duration: 250, onComplete: () => ring.destroy() });
    const d = V(this.player.x - e.s.x, this.player.y - (e.s.y + 4));
    if (d.length() < range && Math.abs(Phaser.Math.Angle.Wrap(d.angle() - e.dir.angle())) < arc) this.incoming(e);
  }

  /** 적의 공격이 플레이어에게 닿았다 → 패링 / 막기 / 회피 / 피격 판정 */
  private incoming(e: Enemy, dmg = e.k.dmg) {
    if (this.dead) return;
    if (this.parryT > 0) return this.parrySuccess(e);
    if (this.guardT > 0) return this.guardBlock(e);
    if (this.rollT > 0.03) {
      if (test.cur) test.cur.rollDodges++;
      return; // 구르기 무적
    }
    if (this.invuln > 0) return;
    this.hp -= dmg;
    run.hits++;
    sfx('hurt');
    this.lastHitBy = e.k.label;
    if (test.cur) test.cur.hitsTaken[e.k.label] = (test.cur.hitsTaken[e.k.label] ?? 0) + 1;
    hud.setHp(this.hp, this.cs.maxHp);
    this.invuln = P.hurtInvuln;
    this.aimT = 0; // 맞으면 정조준이 끊긴다
    if (this.cs.coward) this.slowT = 1;
    this.cameras.main.shake(120, 0.008);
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
    const kb = e.k === KINDS.boss ? 40 : 170;
    e.s.setVelocity(away.x * kb, away.y * kb);
  }

  private parrySuccess(e: Enemy) {
    this.parryT = 0;
    this.parryMiss = 0;
    this.guardT = P.guardTime; // 이제 잠깐 동안 모든 공격을 막는다
    if (test.cur) test.cur.parrySuccess++;
    this.stunEnemy(e);
    this.spark(e, 2);
    this.cameras.main.shake(70, 0.004);
    this.cameras.main.flash(50, 255, 255, 255);
    hud.toast('패링!');
    sfx('parry');
    // 아주 잠깐 멈춰서 손맛을 준다
    this.freeze(0.09);
  }

  /** 히트스톱: 아주 잠깐 멈춰서 타격감을 준다 */
  private freeze(t: number) {
    if (this.hitstop <= 0) this.physics.pause();
    this.hitstop = Math.max(this.hitstop, t);
  }

  private guardBlock(e: Enemy) {
    if (test.cur) test.cur.guardBlocks++;
    sfx('block');
    this.stunEnemy(e);
    this.spark(e, 1.3);
    this.cameras.main.shake(40, 0.003);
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
    const where = this.room === BOSS_ROOM ? '1층 보스방' : `1층 ${this.room}번 방`;
    this.time.delayedCall(700, () => hud.showEnd('사망', `${where}에서 쓰러졌다. 부활은 없다.<br>${this.record()}<br>거점에서 새 사람으로 다시 도전한다.`));
  }

  /** 1층 보스를 쓰러뜨리고 위로 올라갔다 */
  private clearFloor() {
    this.dead = true; // 더 움직이지 않게
    this.player.setVelocity(0, 0);
    sfx('reward');
    hud.showEnd('1층 돌파', `문지기를 쓰러뜨리고 위로 올라섰다.<br>${this.record()}<br><small>2층은 아직 만들어지지 않았다. 거점으로 돌아가 다른 사람으로도 도전해 보자.</small>`);
  }

  private record() {
    const m = Math.floor(run.time / 60), sec = Math.floor(run.time % 60);
    const who = describe({ ...this.char, traits: [...this.char.traits, ...run.traits] });
    return `<b>${who} · ${this.cs.weapon.name}</b><br>걸린 시간 ${m}분 ${sec}초 · 쓰러뜨린 적 ${run.kills} · 맞은 횟수 ${run.hits}`;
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
      resetRun();
      return void this.scene.restart({ room: 1 });
    }
    this.scene.restart({ room: 0 }); // 거점으로
  }
}

