// 능력치 뼈대: 몸의 기본 능력치 + 손에 든 것 + 덧붙는 효과(Mod)를 한 곳에서 계산한다.
// 나중에 장비, 나이, 특성, 부상, 숙련도도 Mod로 더하면 된다.

export type StatKey = 'maxHp' | 'speed' | 'rollCd' | 'atkCd' | 'dmg' | 'range' | 'arc';
export type Stats = Record<StatKey, number>;

/** 능력치에 덧붙는 효과. add를 먼저 더하고, 그다음 mul을 곱한다 */
export interface Mod {
  from: string; // 어디서 왔는지 (예: '팔 피로')
  stat: StatKey;
  add?: number;
  mul?: number;
}

/** 기술 칸: 우클릭(왼손), Q(주무기), E, R, Shift. 장비가 칸을 채운다 (지금은 검의 Q만 임시로) */
export type SkillSlot = 'rmb' | 'q' | 'e' | 'r' | 'shift';
export type SkillId = 'swordWave';

/** 연속 공격의 한 동작. 기본 수치에 곱한다 */
export interface Swing {
  from: number; to: number; // 휘두르는 시작과 끝 각도 (조준 방향 기준, 라디안)
  dmg?: number; cd?: number; range?: number;
}

/** 손에 든 것 (맨손 또는 무기) */
export interface Hand {
  id: string;
  name: string;
  atkCd: number; // 공격 간격 (초)
  dmg: number;
  range: number; // 닿는 거리
  arc: number; // 휘두르는 각도의 절반 (라디안)
  combo?: Swing[]; // 있으면 누를 때마다 다음 동작으로 이어진다
  comboWindow?: number; // 이 시간 안에 다시 누르면 다음 동작
  skills: Partial<Record<SkillSlot, SkillId>>;
}

export const HANDS: Record<string, Hand> = {
  // 맨손 주먹: 짧은 사거리, 피해 1, 초당 2.5회
  fist: { id: 'fist', name: '맨손', atkCd: 0.4, dmg: 1, range: 16, arc: 0.7, skills: {} },
  // 검: 주먹보다 간격은 길지만 넓고 길게 벤다. 가로 → 반대로 → 내려 베기
  sword: {
    id: 'sword', name: '검', atkCd: 0.55, dmg: 3, range: 29, arc: 1.1, comboWindow: 0.8,
    combo: [
      { from: -1.3, to: 1.3 },
      { from: 1.3, to: -1.3 },
      { from: -2.0, to: 0.8, dmg: 1.5, cd: 1.3, range: 1.1 },
    ],
    skills: { q: 'swordWave' }, // 한손검: Q 하나. 우클릭은 왼손 장비가 정한다
  },
};

/** 기술 수치 (임시) */
export const SKILLS = {
  // 검기: 조준 방향으로 날아가는 베기. 벽에 막히고, 맞은 것은 뚫고 지나간다
  swordWave: { name: '검기', cd: 2, dmg: 2, speed: 260, reach: 96 },
};

/** 지금 캐릭터: 20대, 특성 없음 (캐릭터 만들기는 나중에) */
export const CHARACTER = { label: '20대' };
const BODY = { maxHp: 100, speed: 110, rollCd: 0.51 }; // 체력은 100 기준

export function calcStats(hand: Hand, mods: Mod[] = []): Stats {
  const s: Stats = { ...BODY, atkCd: hand.atkCd, dmg: hand.dmg, range: hand.range, arc: hand.arc };
  for (const m of mods) if (m.add) s[m.stat] += m.add;
  for (const m of mods) if (m.mul !== undefined) s[m.stat] *= m.mul;
  return s;
}

// ───────────── 팔 피로 ─────────────
// 주먹 1번에 부담 +1, 부담은 늘 초당 0.5씩 빠진다.
// 쉬지 않고 치면(초당 2.5회) 7초쯤 부담 14에서 피로가 시작되고, 5초를 더 치면 24에서 최대(50% 감소).
// 1.2초 동안 안 치면 빨리 빠져서, 최대 부담도 쉬기 시작해 3초면 다 풀린다.
export const FATIGUE = {
  perPunch: 1,
  drain: 0.5,
  restAfter: 1.2,
  fullRest: 3,
  showAt: 10, // 이때부터 머리 위 막대가 흐리게 보인다 (쉬지 않고 치면 약 5초)
  start: 14,
  max: 24,
  maxPenalty: 0.5,
};
const REST_DRAIN = (FATIGUE.max - FATIGUE.drain * FATIGUE.restAfter) / (FATIGUE.fullRest - FATIGUE.restAfter);

/** 쉰 시간(restT)에 따라 부담을 줄인다 */
export function drainLoad(load: number, restT: number, dt: number) {
  const rate = restT >= FATIGUE.restAfter ? REST_DRAIN : FATIGUE.drain;
  return Math.max(0, load - rate * dt);
}

/** 부담에 따른 감소 비율 (0 ~ 0.5) */
export function fatiguePenalty(load: number) {
  const t = (load - FATIGUE.start) / (FATIGUE.max - FATIGUE.start);
  return Math.min(1, Math.max(0, t)) * FATIGUE.maxPenalty;
}

/** 피로를 능력치 효과로: 공격 속도와 위력이 함께 줄어든다 */
export function fatigueMods(load: number): Mod[] {
  const p = fatiguePenalty(load);
  if (p <= 0) return [];
  return [
    { from: '팔 피로', stat: 'atkCd', mul: 1 / (1 - p) },
    { from: '팔 피로', stat: 'dmg', mul: 1 - p },
  ];
}
