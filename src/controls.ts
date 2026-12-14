import * as THREE from 'three';

// 카메라 조작 방식 3가지. 플레이해 보고 하나를 고르거나 섞기 위한 실험용.
export const MODES = [
  {
    name: '드래그 회전',
    desc: '커서는 자유. <b>마우스 가운데 버튼이나 오른쪽 버튼을 누른 채 좌우로 끌면</b> 화면이 돌아갑니다. (라그나로크, MMO 방식)',
  },
  {
    name: '가장자리 회전',
    desc: '커서는 자유. <b>커서를 화면 왼쪽/오른쪽 끝의 노란 띠에 대면</b> 그쪽으로 돌아갑니다. (RTS 방식)',
  },
  {
    name: '마우스 고정',
    desc: '<b>화면을 클릭하면 커서가 사라지고</b>, 마우스를 좌우로 움직이는 만큼 돌아갑니다. 조준은 화면의 노란 원. Esc로 해제. (TPS 방식)',
  },
];

export const PITCH = THREE.MathUtils.degToRad(48); // 내려다보는 각도 (고정)
const KEY_TURN_SPEED = 1.8; // Q/E 회전 속도 (라디안/초)
const DRAG_SENS = 0.006;
const LOCK_SENS = 0.004;
const EDGE_ZONE = 0.06; // 화면 폭의 6%
const EDGE_SPEED = 2.2;

export class Controls {
  readonly keys = new Set<string>();
  mode = 0;
  yaw = Math.PI / 4;
  zoom = 17;
  /** 화면 위 커서 위치 (-1 ~ 1) */
  readonly ndc = new THREE.Vector2();
  private cursorX = -1; // 픽셀, 가장자리 판정용 (-1 = 화면 밖)
  locked = false;
  /** 이번 프레임에 처리할 입력 */
  attackPressed = false;
  rightTap = false;
  onModeChange: (mode: number) => void = () => {};
  private drag: { moved: number; button: number } | null = null;

  constructor(private readonly el: HTMLElement) {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousedown', (e) => this.down(e));
    window.addEventListener('mouseup', (e) => this.up(e));
    window.addEventListener('mousemove', (e) => this.move(e));
    el.addEventListener('mouseleave', () => (this.cursorX = -1));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = THREE.MathUtils.clamp(this.zoom + e.deltaY * 0.01, 7, 24);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => (this.locked = document.pointerLockElement === el));
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (n >= 0) this.setMode(n);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  setMode(n: number) {
    this.mode = n;
    this.drag = null;
    if (n !== 2 && this.locked) document.exitPointerLock();
    this.onModeChange(n);
  }

  private down(e: MouseEvent) {
    if (this.mode === 2 && !this.locked) {
      // 첫 클릭은 커서를 잠그는 데만 쓴다
      try {
        const r = this.el.requestPointerLock() as unknown;
        if (r instanceof Promise) r.catch(() => {});
      } catch {
        /* 잠금 미지원 */
      }
      return;
    }
    if (e.button === 0) this.attackPressed = true;
    if (e.button === 1) e.preventDefault();
    if (e.button === 1 || e.button === 2) this.drag = { moved: 0, button: e.button };
  }

  private up(e: MouseEvent) {
    if (this.drag && e.button === this.drag.button) {
      if (this.drag.button === 2 && this.drag.moved < 5) this.rightTap = true;
      this.drag = null;
    }
  }

  private move(e: MouseEvent) {
    if (this.locked) {
      this.yaw -= e.movementX * LOCK_SENS;
      return;
    }
    const rect = this.el.getBoundingClientRect();
    this.cursorX = (e.clientX - rect.left) / rect.width;
    this.ndc.set(this.cursorX * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    if (this.drag && this.mode === 0) {
      this.drag.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      this.yaw -= e.movementX * DRAG_SENS;
    }
  }

  update(dt: number) {
    if (this.keys.has('KeyQ')) this.yaw += KEY_TURN_SPEED * dt;
    if (this.keys.has('KeyE')) this.yaw -= KEY_TURN_SPEED * dt;
    if (this.mode === 1 && this.cursorX >= 0) {
      if (this.cursorX < EDGE_ZONE) this.yaw += EDGE_SPEED * dt * (1 - this.cursorX / EDGE_ZONE);
      else if (this.cursorX > 1 - EDGE_ZONE) this.yaw -= EDGE_SPEED * dt * (1 - (1 - this.cursorX) / EDGE_ZONE);
    }
  }

  /** 카메라 기준 앞/오른쪽 방향 (땅 위) */
  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  right(out = new THREE.Vector3()) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  placeCamera(cam: THREE.PerspectiveCamera, target: THREE.Vector3) {
    const h = Math.cos(PITCH) * this.zoom;
    cam.position.set(target.x + Math.sin(this.yaw) * h, target.y + Math.sin(PITCH) * this.zoom, target.z + Math.cos(this.yaw) * h);
    cam.lookAt(target);
  }
}
