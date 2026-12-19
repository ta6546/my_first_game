// 적 능력치와 공격도 데이터로 둔다. 캐릭터와 같은 방식(기본값 + Mod)으로 계산할 수 있게.

export type EnemyStatKey = 'maxHp' | 'def' | 'speed' | 'dmg';
export type EnemyStats = Record<EnemyStatKey, number>;

/** 범위 공격 1종. 예고(windup) 동안 바닥에 범위가 보이고, 안쪽이 차오르다 꽉 차면 맞는다 */
export interface AttackDef {
  id: string;
  shape: 'circle' | 'fan' | 'line';
  reach: number; // 원: 반지름, 부채꼴: 반지름, 직선: 길이
  arc?: number; // 부채꼴 각도의 절반 (라디안)
  width?: number; // 직선 폭
  trigger: number; // 플레이어가 이 거리 안에 오면 공격을 시작한다
  windup: [number, number]; // 예고 시간 (초): 이 사이에서 무작위
}

export interface EnemyDef {
  id: string;
  name: string;
  stats: EnemyStats;
  recover: number; // 공격 뒤 멈춰 있는 시간
  rest: number; // 다음 공격까지 쉬는 시간 (쫓아오기만 함)
  attacks: AttackDef[];
}

export const ENEMIES: Record<string, EnemyDef> = {
  // 시험용: 대검 괴물. 체력 무한(안 죽음), 아주 느리게 다가온다 (플레이어의 40%)
  greatsword: {
    id: 'greatsword',
    name: '대검 괴물',
    stats: { maxHp: Infinity, def: 0, speed: 44, dmg: 10 },
    recover: 0.7,
    rest: 0.6,
    attacks: [
      { id: 'slam', shape: 'circle', reach: 40, trigger: 30, windup: [0.5, 1] }, // 원형: 주변 내려찍기
      { id: 'sweep', shape: 'fan', reach: 56, arc: Math.PI / 3, trigger: 44, windup: [0.5, 1] }, // 부채꼴: 앞을 휩쓸기
      { id: 'cleave', shape: 'line', reach: 96, width: 20, trigger: 80, windup: [0.5, 1] }, // 직선: 앞으로 길게 내려찍기
    ],
  },
};

/** 맞은 피해: 방어만큼 줄어든다 (방어는 아직 0) */
export function takenDamage(dmg: number, def: number) {
  return Math.max(0, dmg - def);
}
