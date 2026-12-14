import type { BotKind } from './bot';
import type { JobId } from './character';

// 자동 테스트 기록. 주소에 ?test=expert&runs=10 을 붙이면 화면 없이 빠르게 여러 판을 돌린다.

export interface RunStats {
  bot: BotKind;
  job: JobId;
  room: number; // 마지막으로 도달한 방
  result: 'death' | 'timeout' | 'cleared';
  cause?: string; // 마지막 일격을 날린 적
  gameTime: number; // 초
  roomTimes: number[]; // 방마다 정리하는 데 걸린 시간
  hitsTaken: Record<string, number>;
  shots: number;
  shotHits: number;
  parries: number; // 무기 기술(우클릭) 사용 횟수
  parrySuccess: number; // 패링 성공 (식칼)
  guardBlocks: number;
  rolls: number;
  rollDodges: number;
  stuck: number;
  bugs: string[];
}

const params = new URLSearchParams(location.search);
const bot = params.get('test') as BotKind | null;

export const test = {
  on: !!bot,
  bot: bot ?? 'expert',
  job: (params.get('job') ?? 'police') as JobId,
  runs: Number(params.get('runs') ?? 10),
  roomCap: Number(params.get('rooms') ?? 8), // 이 방까지 깨면 "클리어"로 친다
  roomTimeout: 120, // 한 방에서 이 시간(초)이 지나도 안 끝나면 막힌 것으로 본다
  done: false,
  results: [] as RunStats[],
  cur: null as RunStats | null,

  newRun() {
    test.cur = {
      bot: test.bot, job: test.job, room: 1, result: 'death', gameTime: 0, roomTimes: [], hitsTaken: {},
      shots: 0, shotHits: 0, parries: 0, parrySuccess: 0, guardBlocks: 0, rolls: 0, rollDodges: 0, stuck: 0, bugs: [],
    };
    return test.cur;
  },

  bug(text: string) {
    const c = test.cur;
    if (c && !c.bugs.includes(text)) c.bugs.push(text);
  },

  /** 한 판이 끝났다. 더 돌릴 판이 남았으면 true */
  endRun(result: RunStats['result'], cause?: string) {
    if (!test.cur) return false;
    test.cur.result = result;
    test.cur.cause = cause;
    test.results.push(test.cur);
    test.cur = null;
    if (test.results.length >= test.runs) test.done = true;
    return !test.done;
  },
};

(window as unknown as { __test: typeof test }).__test = test;
