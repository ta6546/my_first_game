import * as THREE from 'three';

// 3인칭 등 뒤 시점. 카메라(=캐릭터가 보는 방향)는 Q/E로만 돌린다.
// 마우스 커서는 상자 클릭 같은 상호작용에만 쓴다.

const TURN_SPEED = 1.9; // Q/E 회전 최고 속도 (라디안/초)
const TURN_ACCEL = 10; // 클수록 회전이 즉시 붙고 즉시 멈춘다

export class Controls {
  readonly keys = new Set<string>();
  yaw = Math.PI / 4;
  private yawVel = 0;
  /** 카메라 거리 배율 (휠로 조절) */
  zoom = 1;
  /** 화면 위 커서 위치 (-1 ~ 1) */
  readonly ndc = new THREE.Vector2(0, -2);
  /** 이번 프레임에 처리할 입력 */
  clickPressed = false;
  attackPressed = false;
  searchPressed = false;

  constructor(el: HTMLElement) {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.clickPressed = true;
    });
    el.addEventListener('mousemove', (e) => {
      const r = el.getBoundingClientRect();
      this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    });
    el.addEventListener('mouseleave', () => this.ndc.set(0, -2));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = THREE.MathUtils.clamp(this.zoom + e.deltaY * 0.001, 0.6, 1.8);
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat && e.code === 'Space') this.attackPressed = true;
      if (!e.repeat && e.code === 'KeyF') this.searchPressed = true;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  update(dt: number) {
    const dir = (this.keys.has('KeyQ') ? 1 : 0) - (this.keys.has('KeyE') ? 1 : 0);
    this.yawVel += (dir * TURN_SPEED - this.yawVel) * Math.min(1, dt * TURN_ACCEL);
    this.yaw += this.yawVel * dt;
  }

  /** 카메라(=캐릭터) 기준 앞/오른쪽 방향 (땅 위) */
  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  right(out = new THREE.Vector3()) {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  /** 플레이어 등 뒤 낮은 위치에서 앞쪽 멀리를 바라본다 */
  placeCamera(cam: THREE.PerspectiveCamera, player: THREE.Vector3) {
    const f = this.forward();
    const back = 6.5 * this.zoom, up = 3.1 * this.zoom;
    cam.position.set(player.x - f.x * back, up, player.z - f.z * back);
    cam.lookAt(player.x + f.x * 4, 0.9, player.z + f.z * 4);
  }
}
