// 캐릭터 만들기: 직업, 나이, 특성. 그리고 그 조합으로 계산되는 능력치.

export type WeaponId = 'bat' | 'pistol' | 'knife';
export type AltId = 'push' | 'aim' | 'parry';

export interface Weapon {
  name: string;
  type: 'melee' | 'gun';
  cd: number; // 공격 간격 (초)
  dmg: number;
  range: number; // 근접: 닿는 거리 / 총: 사거리
  arc: number; // 근접: 휘두르는 각도의 절반 (라디안)
  knock: number;
  alt: AltId; // 우클릭
  altCd: number;
}

export const WEAPONS: Record<WeaponId, Weapon> = {
  bat: { name: '각목', type: 'melee', cd: 0.55, dmg: 2, range: 26, arc: 1.1, knock: 170, alt: 'push', altCd: 1.2 },
  pistol: { name: '권총', type: 'gun', cd: 0.5, dmg: 1, range: 224, arc: 0, knock: 60, alt: 'aim', altCd: 1.5 },
  knife: { name: '식칼', type: 'melee', cd: 0.3, dmg: 1, range: 20, arc: 0.9, knock: 90, alt: 'parry', altCd: 1.6 },
};

export const ALT_NAMES: Record<AltId, string> = { push: '밀치기', aim: '정조준 사격', parry: '패링' };

export type JobId = 'citizen' | 'police' | 'chef';
export const JOBS: Record<JobId, { name: string; weapon: WeaponId; points: number; perk: string }> = {
  citizen: { name: '시민', weapon: 'bat', points: 8, perk: '특별한 재주는 없지만 특성 포인트가 많다' },
  police: { name: '경찰', weapon: 'pistol', points: 3, perk: '사격 훈련: 사격 간격 -10%' },
  chef: { name: '요리사', weapon: 'knife', points: 5, perk: '칼질 숙련: 근접 공격 간격 -15%' },
};

export type AgeId = 'young' | 'mid' | 'old';
export const AGES: Record<AgeId, { name: string; points: number; maxHp: number; rollMul: number; desc: string }> = {
  young: { name: '20대', points: -2, maxHp: 0, rollMul: 0.85, desc: '몸이 가볍다: 구르기 쿨타임 -15%, 특성 포인트 -2' },
  mid: { name: '40대', points: 0, maxHp: 0, rollMul: 1, desc: '보통' },
  old: { name: '60대 이상', points: 4, maxHp: -1, rollMul: 1.25, desc: '경험이 많다: 특성 포인트 +4, 대신 최대 체력 -1, 구르기 쿨타임 +25%' },
};

export type TraitId = 'agile' | 'tough' | 'calm' | 'resilient' | 'frail' | 'sluggish' | 'unlucky' | 'coward';
export const TRAITS: { id: TraitId; name: string; cost: number; desc: string }[] = [
  { id: 'agile', name: '날렵함', cost: 3, desc: '구르기 쿨타임 -20%' },
  { id: 'tough', name: '튼튼함', cost: 3, desc: '최대 체력 +1' },
  { id: 'calm', name: '침착함', cost: 4, desc: '패링 판정 시간 +0.08초' },
  { id: 'resilient', name: '회복력', cost: 3, desc: '다음 방으로 갈 때 회복량 +1' },
  { id: 'frail', name: '허약함', cost: -3, desc: '최대 체력 -1' },
  { id: 'sluggish', name: '둔함', cost: -2, desc: '구르기 쿨타임 +20%' },
  { id: 'unlucky', name: '불운', cost: -2, desc: '다음 방으로 갈 때 절반의 확률로 회복을 못 함' },
  { id: 'coward', name: '겁쟁이', cost: -2, desc: '맞으면 1초 동안 이동 속도 -40%' },
];

export interface Character {
  job: JobId;
  age: AgeId;
  traits: TraitId[];
}

export function pointsLeft(c: Character) {
  return JOBS[c.job].points + AGES[c.age].points - c.traits.reduce((s, t) => s + TRAITS.find((x) => x.id === t)!.cost, 0);
}

/** 캐릭터 조합으로 실제 능력치를 계산한다 */
export function statsOf(c: Character, weaponId: WeaponId = JOBS[c.job].weapon) {
  const has = (t: TraitId) => c.traits.includes(t);
  const weapon = { ...WEAPONS[weaponId] };
  if (c.job === 'police' && weapon.type === 'gun') weapon.cd *= 0.9;
  if (c.job === 'chef' && weapon.type === 'melee') weapon.cd *= 0.85;
  return {
    weapon,
    maxHp: 6 + AGES[c.age].maxHp + (has('tough') ? 1 : 0) - (has('frail') ? 1 : 0),
    rollCd: 0.6 * AGES[c.age].rollMul * (has('agile') ? 0.8 : 1) * (has('sluggish') ? 1.2 : 1),
    parryWindow: 0.2 + (has('calm') ? 0.08 : 0),
    roomHeal: 1 + (has('resilient') ? 1 : 0),
    unlucky: has('unlucky'),
    coward: has('coward'),
  };
}
export type Stats = ReturnType<typeof statsOf>;

export function describe(c: Character) {
  const t = c.traits.map((id) => TRAITS.find((x) => x.id === id)!.name);
  return [JOBS[c.job].name, AGES[c.age].name, ...t].join(' · ');
}

// 지금 고른 캐릭터. 브라우저에 저장해 두고 "지난번 설정"으로 불러온다.
const KEY = 'myfirstgame.character';
export let current: Character = { job: 'citizen', age: 'mid', traits: [] };
export let last: Character | null = null;
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (saved && JOBS[saved.job as JobId] && AGES[saved.age as AgeId]) {
    last = saved;
    current = saved;
  }
} catch {
  /* 저장소를 못 쓰는 환경 */
}

export function setCharacter(c: Character) {
  current = c;
  last = c;
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* 무시 */
  }
}
