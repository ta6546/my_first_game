import Phaser from 'phaser';
import type { Enemy } from './enemies';

// 여러 파일이 함께 쓰는 수치와 모양

export const T = 16; // 타일 크기 (월드 단위. 화면 도트로는 48px)
export const COLS = 40, ROWS = 22;
export const OY = 4;
export const DOOR = [19, 20]; // 위쪽 벽의 탑 입구 (열)
export const DOOR_X = 20 * T;
export const HUB = { c0: 9, c1: 30, r1: 12 }; // 거점은 이 범위만 바닥

// 보이는 범위 1280x720 기준: 캔버스 1920x1080을 4.5배 확대 → 가로 약 27칸, 세로 15칸
export const ZOOM = 4.5;
export const HERO_SCALE = 1 / 3; // 64px 그림을 월드 단위로 줄이는 비율

// 몸과 손의 능력치는 character.ts
export const P = {
  rollTime: 0.28, rollSpeed: 200, // 구르기: 무적 없음. 순간적으로 약 3.5칸
  deadTime: 1.5, // 쓰러져 있는 시간. 그 뒤 제자리 부활
};

export type V2 = Phaser.Math.Vector2;
export const V = (x = 0, y = 0) => new Phaser.Math.Vector2(x, y);

/** 공격에 맞는 것 (허수아비, 적) */
export interface Target {
  s: Phaser.Physics.Arcade.Sprite;
  flashT: number;
  r: number; // 맞는 크기 (사거리에 더한다)
  enemy?: Enemy;
}

/** 글자 스타일 (머리 위에 뜨는 작은 글씨) */
export const SMALL_TEXT = { fontFamily: '"Noto Sans KR", sans-serif', fontStyle: 'bold', stroke: '#100c18', strokeThickness: 1.5 };

/** 한글 이름 끝에 받침이 있나 (을/를 고르기) */
export function hasBatchim(word: string) {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}
