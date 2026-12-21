import { type Hand, HANDS } from './character';

// 아이템: F로 주워 인벤토리(가방)에 넣고, 인벤토리에서 장비창에 장착한다.
// 장비창은 오른손(주무기)과 왼손(방패, 보조 장비). 양손 무기는 없다.
// 다른 칸(머리, 몸, 신발, 아티팩트)은 다음 단계에서 늘린다.

export type EquipSlot = 'right' | 'left';

/** 가방의 갈래. 갈래마다 한도가 따로 있다 */
export type BagTab = 'equip' | 'use' | 'etc';
export const BAG_TABS: BagTab[] = ['equip', 'use', 'etc'];
export const BAG_NAMES: Record<BagTab, string> = { equip: '장비', use: '소모', etc: '기타' };
/** 가방 한도 (칸 수, 임시). 장비가 기준: 장비는 드물게 나온다 */
export const BAG_LIMIT: Record<BagTab, number> = { equip: 6, use: 6, etc: 8 };

/** 막기 성능 (방패 등). 장비마다 다르다 */
export interface Guard {
  reduce: number; // 막았을 때 줄이는 비율
  perfect: number; // 완전히 막을 확률
  arc: number; // 막는 범위: 바라보는 방향에서 양옆으로 이만큼 (라디안)
  slow: number; // 막는 동안 이동 속도 배율
}

export interface ItemDef {
  id: string;
  name: string;
  bag: BagTab; // 가방의 어느 갈래에 들어가나
  slot?: EquipSlot; // 장착하는 칸 (장비만)
  hand?: Hand; // 오른손 무기라면 손에 든 것
  guard?: Guard; // 왼손 방패라면 막기 성능 (우클릭)
  texture: string;
}

export const ITEMS: Record<string, ItemDef> = {
  sword: { id: 'sword', name: '검', bag: 'equip', slot: 'right', hand: HANDS.sword, texture: 'sword' },
  // 나무 방패: 앞쪽 90도를 막는다. 피해 60% 감소, 20% 확률로 완전히 막음
  woodShield: {
    id: 'woodShield', name: '나무 방패', bag: 'equip', slot: 'left', texture: 'shield',
    guard: { reduce: 0.6, perfect: 0.2, arc: Math.PI / 4, slow: 0.45 },
  },
};

export const SLOT_NAMES: Record<EquipSlot, string> = { right: '오른손', left: '왼손' };
