import Phaser from 'phaser';
import { makeArt } from '../art';
import { hud } from '../hud';

const T = 16; // 타일 크기
const COLS = 40, ROWS = 22;
const OY = 4; // 640x360 화면에 352px 방을 가운데 놓기 위한 여백
const DOOR = [19, 20]; // 위쪽 벽의 문 위치 (열)

type V2 = Phaser.Math.Vector2;
const V = (x = 0, y = 0) => new Phaser.Math.Vector2(x, y);

// ───────────── 수치 (손맛 조절은 여기서) ─────────────
const P = {
  speed: 110,
  maxHp: 6,
  fireCd: 0.5, // 초당 2발
  bulletSpeed: 320, bulletLife: 0.7, bulletDmg: 1, autoRange: 150,
  parryWindow: 0.2, parryCd: 0.55, parryMiss: 0.3, // 패링 실패 시 경직
  rollTime: 0.28, rollSpeed: 270, rollCd: 0.6,
  hurtInvuln: 0.9,
};

interface Kind {
  tex: string; hp: number; speed: number; range: number;
  windup: number; attack: number; recover: number; stun: number; dmg: number;
}
const KINDS: Record<'imp' | 'brute', Kind> = {
  // 잡귀: 멈칫한 뒤 직선으로 돌진
  imp: { tex: 'imp', hp: 2, speed: 52, range: 48, windup: 0.45, attack: 0.2, recover: 0.6, stun: 1.2, dmg: 1 },
  // 덩치: 빨간 영역을 보여 준 뒤 앞쪽을 내려침
  brute: { tex: 'brute', hp: 6, speed: 30, range: 30, windup: 0.75, attack: 0.15, recover: 0.9, stun: 1.6, dmg: 2 },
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
}

export class GameScene extends Phaser.Scene {
  private room = 1;
  private hp = P.maxHp;
  private player!: Phaser.Physics.Arcade.Sprite;
  private enemies: Enemy[] = [];
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private doorTiles: Phaser.GameObjects.Image[] = [];
  private doorBlock: Phaser.Physics.Arcade.Image[] = [];
  private doorOpen = false;
  private fx!: Phaser.GameObjects.Graphics;

  // 플레이어 상태
  private aim = V(0, -1);
  private moveDir = V(0, -1);
  private attackCd = 0;
  private parryT = 0; private parryCd = 0; private parryMiss = 0;
  private rollT = 0; private rollCd = 0; private rollDir = V();
  private invuln = 0;
  private hitstop = 0;
  private dead = false;
  private ghostT = 0;
  private gun!: Phaser.GameObjects.Image;
  private bullets: Phaser.Physics.Arcade.Image[] = [];

  // 입력
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private wantAttack = false; private wantParry = false; private wantRoll = false;
  private usingMouse = false;
  autoAim = false;

  constructor() {
    super('Game');
  }

  init(data: { room?: number; hp?: number }) {
    this.room = data.room ?? 1;
    this.hp = data.hp ?? P.maxHp;
    Object.assign(this, {
      enemies: [], bullets: [], doorTiles: [], doorBlock: [], doorOpen: false, dead: false,
      attackCd: 0, parryT: 0, parryCd: 0, parryMiss: 0, rollT: 0, rollCd: 0, invuln: 0, hitstop: 0,
    });
  }

  preload() {
    if (!this.textures.exists('player')) makeArt(this);
  }

  create() {
    this.buildRoom();
    this.fx = this.add.graphics().setDepth(-500);

    this.player = this.physics.add.sprite(COLS * T / 2, OY + (ROWS - 3) * T, 'player');
    this.player.body!.setSize(8, 6).setOffset(3, 9);
    this.gun = this.add.image(0, 0, 'gun').setOrigin(0.2, 0.3);
    this.physics.add.collider(this.player, this.walls);
    // 2배 확대한 카메라가 플레이어를 부드럽게 따라간다 (방이 화면보다 크다)
    this.cameras.main.setZoom(2).setBounds(0, 0, COLS * T, OY * 2 + ROWS * T).startFollow(this.player, true, 0.15, 0.15);

    this.spawnEnemies();

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,K,SPACE,T,R') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-J', () => (this.wantAttack = true));
    kb.on('keydown-K', () => (this.wantParry = true));
    kb.on('keydown-SPACE', () => (this.wantRoll = true));
    kb.on('keydown-T', () => {
      this.autoAim = !this.autoAim;
      hud.setAuto(this.autoAim);
      hud.toast(`자동 조준 ${this.autoAim ? '켜짐' : '꺼짐'}`);
    });
    kb.on('keydown-R', () => this.dead && this.restartRun());

    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) this.usingMouse = true;
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.rightButtonDown()) this.wantParry = true;
      else if (p.leftButtonDown()) this.wantAttack = true;
    });

    this.autoAim = hud.auto;
    hud.setRoom(this.room);
    hud.setHp(this.hp, P.maxHp);
    hud.setLeft(this.enemies.length);
    hud.onRestart = () => this.restartRun();
    (window as unknown as { scene: GameScene }).scene = this;
  }

  // ───────────── 방 만들기 ─────────────
  private buildRoom() {
    const grid: number[][] = Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => (r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1 ? 1 : 0)),
    );
    // 기둥 몇 개 (시작 위치, 문 앞 통로는 비워 둔다)
    const count = Phaser.Math.Between(3, 6);
    for (let i = 0, tries = 0; i < count && tries < 100; tries++) {
      const w = Phaser.Math.Between(1, 3), h = Phaser.Math.Between(1, 3);
      const c = Phaser.Math.Between(3, COLS - 4 - w), r = Phaser.Math.Between(3, ROWS - 5 - h);
      if (c + w > 16 && c < 24) continue; // 가운데 세로 통로 비우기
      for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) grid[y][x] = 1;
      i++;
    }

    this.walls = this.physics.add.staticGroup();
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const x = c * T + T / 2, y = OY + r * T + T / 2;
        if (r === 0 && DOOR.includes(c)) {
          this.doorTiles.push(this.add.image(x, y, 'door_closed').setDepth(y + 8));
          const b = this.physics.add.staticImage(x, y, 'door_closed').setVisible(false);
          this.doorBlock.push(b);
          this.walls.add(b);
        } else if (grid[r][c]) {
          this.walls.add(this.add.image(x, y, 'wall').setDepth(y + 8));
        } else {
          const v = Math.random();
          this.add.image(x, y, v < 0.04 ? 'floor2' : v < 0.15 ? 'floor1' : 'floor0').setDepth(-1000);
        }
      }
    this.walls.refresh();
  }

  private spawnEnemies() {
    const n = 2 + this.room;
    for (let i = 0; i < n; i++) {
      const kind = this.room >= 2 && i % 3 === 2 ? KINDS.brute : KINDS.imp;
      let x = 0, y = 0;
      for (let tries = 0; tries < 50; tries++) {
        x = Phaser.Math.Between(2, COLS - 3) * T + T / 2;
        y = OY + Phaser.Math.Between(2, ROWS - 8) * T + T / 2;
        const blocked = this.walls.getChildren().some((w) => Phaser.Math.Distance.Between(x, y, (w as Phaser.GameObjects.Image).x, (w as Phaser.GameObjects.Image).y) < 14);
        if (!blocked && Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) > 120) break;
      }
      const s = this.physics.add.sprite(x, y, kind.tex);
      if (kind === KINDS.brute) s.body!.setSize(12, 6).setOffset(4, 10);
      else s.body!.setSize(8, 5).setOffset(2, 6);
      this.physics.add.collider(s, this.walls);
      this.enemies.push({ s, k: kind, hp: kind.hp, state: 'chase', t: Math.random() * 0.5, dir: V(), hitDone: false, knockT: 0, flashT: 0 });
    }
    for (const a of this.enemies) for (const b of this.enemies) if (a !== b) this.physics.add.collider(a.s, b.s);
  }

  // ───────────── 매 프레임 ─────────────
  update(_time: number, delta: number) {
    if (!hud.started) return;
    const dt = Math.min(delta / 1000, 0.05);
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      if (this.hitstop <= 0) this.physics.resume();
      return;
    }
    this.fx.clear();
    if (!this.dead) this.updatePlayer(dt);
    this.updateBullets(dt);
    for (const e of [...this.enemies]) this.updateEnemy(e, dt);
    this.player.setDepth(this.player.y);
    this.wantAttack = this.wantParry = this.wantRoll = false;

    // 열린 문으로 나가면 다음 방
    if (this.doorOpen && !this.dead && this.player.y < OY + T * 1.2) {
      this.scene.restart({ room: this.room + 1, hp: Math.min(P.maxHp, this.hp + 1) });
    }
  }

  private updatePlayer(dt: number) {
    const k = this.keys;
    const mv = V(
      (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0),
      (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0),
    ).normalize();
    if (mv.lengthSq() > 0) this.moveDir.copy(mv);

    // 조준: 자동 조준 > 마우스 > 이동 방향
    const near = this.nearestEnemy();
    if (this.autoAim && near) this.aim.set(near.s.x - this.player.x, near.s.y - this.player.y).normalize();
    else if (this.usingMouse) {
      const p = this.input.activePointer;
      const d = V(p.worldX - this.player.x, p.worldY - this.player.y);
      if (d.lengthSq() > 4) this.aim.copy(d.normalize());
    } else this.aim.copy(this.moveDir);
    if (this.autoAim && near && Phaser.Math.Distance.Between(near.s.x, near.s.y, this.player.x, this.player.y) < P.autoRange) this.wantAttack = true;

    this.attackCd -= dt; this.parryCd -= dt; this.rollCd -= dt; this.invuln -= dt;

    // 패링 자세 / 실패 경직
    if (this.parryT > 0) {
      this.parryT -= dt;
      if (this.parryT <= 0) this.parryMiss = P.parryMiss;
    } else if (this.parryMiss > 0) this.parryMiss -= dt;
    const busy = this.parryT > 0 || this.parryMiss > 0;

    if (this.wantRoll && this.rollCd <= 0 && !busy && this.rollT <= 0) {
      this.rollT = P.rollTime;
      this.rollCd = P.rollCd;
      this.rollDir.copy(mv.lengthSq() > 0 ? mv : this.aim);
      this.puff(this.player.x, this.player.y + 6);
    }
    if (this.wantParry && this.parryCd <= 0 && this.rollT <= 0 && !busy) {
      this.parryT = P.parryWindow;
      this.parryCd = P.parryCd;
    }
    if (this.wantAttack && this.attackCd <= 0 && this.rollT <= 0 && !busy) this.shoot();

    const body = this.player.body as Phaser.Physics.Arcade.Body;
    if (this.rollT > 0) {
      this.rollT -= dt;
      if (this.rollT <= 0) this.puff(this.player.x, this.player.y + 6);
      body.setVelocity(this.rollDir.x * P.rollSpeed, this.rollDir.y * P.rollSpeed);
      this.ghostT -= dt;
      if (this.ghostT <= 0) {
        this.ghostT = 0.035;
        const g = this.add.image(this.player.x, this.player.y, 'player').setFlipX(this.player.flipX).setAngle(this.player.angle).setAlpha(0.45).setTint(0x7fc8e8).setDepth(this.player.y - 1);
        this.tweens.add({ targets: g, alpha: 0, duration: 180, onComplete: () => g.destroy() });
      }
    } else if (busy) body.setVelocity(0, 0);
    else body.setVelocity(mv.x * P.speed, mv.y * P.speed);

    // 모습
    // 구르기: 구르는 방향으로 한 바퀴(360도) 회전
    if (this.rollT > 0) {
      const t = 1 - this.rollT / P.rollTime;
      this.player.setFlipX(this.rollDir.x < 0).setAngle(t * 360 * (this.rollDir.x < 0 ? -1 : 1));
    } else this.player.setFlipX(this.aim.x < 0).setAngle(0);

    // 총: 조준 방향으로 들고 있다. 위를 겨누면 몸 뒤에 가려진다
    this.gun.setVisible(this.rollT <= 0)
      .setPosition(this.player.x + this.aim.x * 6, this.player.y + 2 + this.aim.y * 5)
      .setRotation(this.aim.angle()).setFlipY(this.aim.x < 0)
      .setDepth(this.player.y + (this.aim.y < -0.3 ? -1 : 1));
    if (this.parryT > 0) this.player.setTintMode(Phaser.TintModes.FILL).setTint(0xbfe8ff);
    else this.player.setTintMode(Phaser.TintModes.MULTIPLY).clearTint();
    this.player.setAlpha(this.invuln > 0 && this.rollT <= 0 ? (Math.floor(this.invuln * 20) % 2 ? 0.3 : 1) : 1);

    // 조준 표시
    this.fx.fillStyle(0xffffff, 0.5);
    this.fx.fillRect(Math.round(this.player.x + this.aim.x * 14) - 1, Math.round(this.player.y + this.aim.y * 14) - 1, 2, 2);
  }

  private nearestEnemy() {
    let best: Enemy | null = null, bd = Infinity;
    for (const e of this.enemies) {
      const d = Phaser.Math.Distance.Between(e.s.x, e.s.y, this.player.x, this.player.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  private shoot() {
    this.attackCd = P.fireCd;
    const tipX = this.player.x + this.aim.x * 13, tipY = this.player.y + 1 + this.aim.y * 11;
    const b = this.physics.add.image(tipX, tipY, 'bullet').setRotation(this.aim.angle()).setDepth(6000);
    b.body!.setSize(4, 4);
    b.setVelocity(this.aim.x * P.bulletSpeed, this.aim.y * P.bulletSpeed);
    b.setData('life', P.bulletLife);
    this.physics.add.collider(b, this.walls, () => this.bulletEnd(b));
    this.bullets.push(b);
    const m = this.add.image(tipX, tipY, 'muzzle').setDepth(6001);
    this.tweens.add({ targets: m, alpha: 0, scale: 1.6, duration: 70, onComplete: () => m.destroy() });
    this.cameras.main.shake(30, 0.0015);
  }

  private updateBullets(dt: number) {
    for (const b of [...this.bullets]) {
      const life = b.getData('life') - dt;
      b.setData('life', life);
      if (life <= 0) { this.bulletEnd(b); continue; }
      for (const e of this.enemies) {
        const r = e.k === KINDS.brute ? 10 : 7;
        if (Phaser.Math.Distance.Between(b.x, b.y, e.s.x, e.s.y) > r) continue;
        // 패링으로 경직된 적에게는 2배 피해
        const dir = (b.body!.velocity as V2).clone().normalize();
        this.bulletEnd(b);
        this.damageEnemy(e, P.bulletDmg * (e.state === 'stun' ? 2 : 1), dir, 60);
        break;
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

  private damageEnemy(e: Enemy, dmg: number, dir: V2, knock = 140) {
    e.hp -= dmg;
    e.flashT = 0.1;
    e.knockT = 0.1;
    e.s.setVelocity(dir.x * knock, dir.y * knock);
    if (e.hp <= 0) this.killEnemy(e);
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
    for (const d of this.doorTiles) d.setTexture('door_open');
    for (const b of this.doorBlock) b.destroy();
    hud.toast('방을 정리했다. 위쪽 문이 열렸다.');
  }

  // ───────────── 적 ─────────────
  private updateEnemy(e: Enemy, dt: number) {
    const s = e.s, k = e.k;
    const toP = V(this.player.x - s.x, this.player.y - s.y);
    const dist = toP.length();
    e.t -= dt;
    e.flashT -= dt;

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
    if (e.k === KINDS.imp) {
      const len = 240 * e.k.attack;
      const ang = e.dir.angle();
      const w = 3;
      const nx = -Math.sin(ang) * w, ny = Math.cos(ang) * w;
      const ex = s.x + e.dir.x * len, ey = s.y + e.dir.y * len;
      this.fx.fillTriangle(s.x + nx, s.y + ny, s.x - nx, s.y - ny, ex + nx, ey + ny);
      this.fx.fillTriangle(s.x - nx, s.y - ny, ex - nx, ey - ny, ex + nx, ey + ny);
    } else {
      const ang = e.dir.angle();
      this.fx.slice(s.x, s.y + 4, 34, ang - 0.9, ang + 0.9);
      this.fx.fillPath();
    }
  }

  private bruteSlam(e: Enemy) {
    this.cameras.main.shake(90, 0.006);
    const ring = this.add.circle(e.s.x + e.dir.x * 18, e.s.y + 4 + e.dir.y * 18, 4).setStrokeStyle(2, 0xffcc88).setDepth(e.s.y + 1);
    this.tweens.add({ targets: ring, scale: 5, alpha: 0, duration: 250, onComplete: () => ring.destroy() });
    const d = V(this.player.x - e.s.x, this.player.y - (e.s.y + 4));
    if (d.length() < 36 && Math.abs(Phaser.Math.Angle.Wrap(d.angle() - e.dir.angle())) < 0.95) this.incoming(e);
  }

  /** 적의 공격이 플레이어에게 닿았다 → 패링 / 회피 / 피격 판정 */
  private incoming(e: Enemy) {
    if (this.dead) return;
    if (this.parryT > 0) return this.parrySuccess(e);
    if (this.invuln > 0 || this.rollT > 0.03) return; // 구르기 무적
    this.hp -= e.k.dmg;
    hud.setHp(this.hp, P.maxHp);
    this.invuln = P.hurtInvuln;
    this.cameras.main.shake(120, 0.008);
    this.cameras.main.flash(80, 120, 0, 0);
    const away = V(this.player.x - e.s.x, this.player.y - e.s.y).normalize().scale(160);
    this.player.setVelocity(away.x, away.y);
    if (this.hp <= 0) this.die();
  }

  private parrySuccess(e: Enemy) {
    this.parryT = 0;
    this.parryMiss = 0;
    this.parryCd = 0.15;
    this.invuln = 0.25;
    e.state = 'stun';
    e.t = e.k.stun;
    e.mark?.destroy();
    e.mark = undefined;
    const away = V(e.s.x - this.player.x, e.s.y - this.player.y).normalize();
    e.knockT = 0.12;
    e.s.setVelocity(away.x * 170, away.y * 170);

    const sp = this.add.image((e.s.x + this.player.x) / 2, (e.s.y + this.player.y) / 2 - 4, 'spark').setDepth(6000).setScale(0.5);
    this.tweens.add({ targets: sp, scale: 2, alpha: 0, angle: 45, duration: 220, onComplete: () => sp.destroy() });
    this.cameras.main.shake(70, 0.004);
    this.cameras.main.flash(50, 255, 255, 255);
    hud.toast('패링!');
    // 아주 잠깐 멈춰서 손맛을 준다
    this.hitstop = 0.09;
    this.physics.pause();
  }

  private die() {
    this.dead = true;
    this.player.setVelocity(0, 0).setAngle(90).setTint(0x888888);
    hud.showDeath(this.room);
  }

  restartRun() {
    hud.hideOverlay();
    this.scene.restart({ room: 1, hp: P.maxHp });
  }
}
