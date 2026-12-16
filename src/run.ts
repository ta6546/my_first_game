// 한 판(런) 동안만 유지되는 것들: 문 보상으로 얻은 무기, 특성, 최대 체력. 죽거나 끝나면 사라진다.
import { TRAITS, WEAPONS, type TraitId, type WeaponId } from './character';

export const FLOOR_ROOMS = 5; // 전투 방 수. 그다음 방이 보스
export const BOSS_ROOM = FLOOR_ROOMS + 1;

export const run = {
  weapon: null as WeaponId | null,
  traits: [] as TraitId[],
  maxHp: 0,
  time: 0,
  kills: 0,
  hits: 0,
};

export function resetRun() {
  Object.assign(run, { weapon: null, traits: [], maxHp: 0, time: 0, kills: 0, hits: 0 });
}

export type RewardId = 'heal' | 'maxhp' | 'weapon' | 'trait';
export interface Reward {
  id: RewardId;
  name: string;
  desc: string;
  icon: string;
  weapon?: WeaponId;
  trait?: TraitId;
}

const GOOD: TraitId[] = ['agile', 'tough', 'calm', 'resilient'];
const ICON: Record<WeaponId, string> = { bat: 'bat', pistol: 'gun', knife: 'knife' };

/** 이번 문에 걸 보상 두 개 (서로 다른 종류) */
export function rollRewards(curWeapon: WeaponId, traits: TraitId[]): Reward[] {
  const pool: Reward[] = [
    { id: 'heal', name: '붕대', desc: '체력 +3', icon: 'i_heal' },
    { id: 'maxhp', name: '단단해진 몸', desc: '최대 체력 +1', icon: 'i_maxhp' },
  ];
  const others = (Object.keys(WEAPONS) as WeaponId[]).filter((w) => w !== curWeapon);
  const w = others[Math.floor(Math.random() * others.length)];
  pool.push({ id: 'weapon', name: WEAPONS[w].name, desc: '무기를 바꾼다', icon: ICON[w], weapon: w });
  const left = GOOD.filter((t) => !traits.includes(t));
  if (left.length) {
    const t = left[Math.floor(Math.random() * left.length)];
    const info = TRAITS.find((x) => x.id === t)!;
    pool.push({ id: 'trait', name: info.name, desc: info.desc, icon: 'star', trait: t });
  }
  // 섞어서 앞의 두 개
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 2);
}

export { ICON as WEAPON_ICON };
