import { type Hand, HANDS } from './character';

// 아이템: F로 주워 인벤토리(가방)에 넣고, 인벤토리에서 장비창에 장착한다.
// 지금은 무기 칸 하나만 있다. 다른 칸(투구, 갑옷, 신발 …)은 장비가 생길 때 늘린다.

export type EquipSlot = 'weapon';

export interface ItemDef {
  id: string;
  name: string;
  slot: EquipSlot;
  hand: Hand; // 무기라면 손에 든 것
  texture: string; // 바닥에 놓였을 때 그림
}

export const ITEMS: Record<string, ItemDef> = {
  sword: { id: 'sword', name: '검', slot: 'weapon', hand: HANDS.sword, texture: 'sword' },
};

export const SLOT_NAMES: Record<EquipSlot, string> = { weapon: '무기' };
