// 자동 테스트 실행기
// 사용법: npm run autotest            (봇마다 10판)
//         npm run autotest -- 30      (봇마다 30판)
// 결과: reports/autotest.md (사람이 읽는 요약), reports/autotest.json (원본 기록)
// 필요: Playwright (npm i -D playwright && npx playwright install chromium)

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const RUNS = Number(process.argv[2] ?? 10);
const ROOMS = 8;
const PORT = 4174;
const BOTS = { random: '막무가내', novice: '초보', expert: '고수' };
const JOBS = { citizen: '시민(각목)', police: '경찰(권총)', chef: '요리사(식칼)' };
const root = path.join(__dirname, '..');

async function main() {
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const browser = await chromium.launch();
  const started = Date.now();
  try {
    const combos = Object.keys(JOBS).flatMap((job) => Object.keys(BOTS).map((bot) => ({ job, bot })));
    const all = await Promise.all(combos.map(async ({ job, bot }) => {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://localhost:${PORT}/?test=${bot}&runs=${RUNS}&rooms=${ROOMS}&job=${job}`);
      await page.waitForFunction(() => window.__test && window.__test.done, null, { timeout: 15 * 60 * 1000, polling: 500 });
      const results = await page.evaluate(() => window.__test.results);
      return { job, bot, results, errors };
    }));
    const secs = Math.round((Date.now() - started) / 1000);
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    fs.writeFileSync(path.join(root, 'reports/autotest.json'), JSON.stringify(all, null, 1));
    const md = report(all, secs);
    fs.writeFileSync(path.join(root, 'reports/autotest.md'), md);
    console.log(md);
  } finally {
    await browser.close();
    server.kill();
  }
}

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
const f1 = (n) => Math.round(n * 10) / 10;

function report(all, secs) {
  const L = [];
  L.push(`# 자동 테스트 보고서`, '');
  L.push(`- 직업 × 봇마다 ${RUNS}판 (직업은 40대, 특성 없음), ${ROOMS}번 방까지 깨면 클리어. 걸린 시간 ${secs}초`, '');
  L.push('## 요약', '');
  L.push('| 직업 | 봇 | 평균 도달 방 | 최고 | 클리어 | 사망 | 막힘 | 명중률 | 기술 성공 | 막기 | 구르기 회피 | 끼임 |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const { job, bot, results: r } of all) {
    const sum = (k) => r.reduce((x, y) => x + y[k], 0);
    L.push(`| ${JOBS[job]} | ${BOTS[bot]} | ${f1(avg(r.map((x) => x.room)))} | ${Math.max(...r.map((x) => x.room))} | ${r.filter((x) => x.result === 'cleared').length} | ${r.filter((x) => x.result === 'death').length} | ${r.filter((x) => x.result === 'timeout').length} | ${pct(sum('shotHits'), sum('shots'))} | ${pct(sum('parrySuccess'), sum('parries'))} (${sum('parrySuccess')}/${sum('parries')}) | ${sum('guardBlocks')} | ${sum('rollDodges')} | ${sum('stuck')} |`);
  }
  L.push('', '- 기술 성공 = 패링 성공 / 무기 기술 사용 횟수 (패링이 아닌 무기는 0)', '', '## 상세', '');
  for (const { job, bot, results: r, errors } of all) {
    L.push(`### ${JOBS[job]} · ${BOTS[bot]}`, '');
    const deaths = {};
    for (const x of r) if (x.result === 'death') deaths[`방 ${x.room}`] = (deaths[`방 ${x.room}`] ?? 0) + 1;
    const causes = {};
    for (const x of r) if (x.cause) causes[x.cause] = (causes[x.cause] ?? 0) + 1;
    const hits = {};
    for (const x of r) for (const [k, v] of Object.entries(x.hitsTaken)) hits[k] = (hits[k] ?? 0) + v;
    const roomT = [];
    for (const x of r) x.roomTimes.forEach((t, i) => (roomT[i] ??= []).push(t));
    const fmt = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || '없음';
    L.push(`- 죽은 방: ${fmt(deaths)}`);
    L.push(`- 죽인 적: ${fmt(causes)}`);
    L.push(`- 맞은 횟수: ${fmt(hits)}`);
    L.push(`- 방 정리 평균 시간(초): ${roomT.map((a, i) => `방${i + 1} ${f1(avg(a))}`).join(', ') || '없음'}`);
    L.push(`- 한 판 평균 시간: ${f1(avg(r.map((x) => x.gameTime)))}초`);
    const bugs = {};
    for (const x of r) for (const b of x.bugs) bugs[b] = (bugs[b] ?? 0) + 1;
    for (const e of errors) bugs[`페이지 오류: ${e}`] = (bugs[`페이지 오류: ${e}`] ?? 0) + 1;
    L.push(`- 발견한 문제: ${Object.keys(bugs).length ? '' : '없음'}`);
    for (const [b, n] of Object.entries(bugs)) L.push(`  - ${b} (${n}판)`);
    L.push('');
  }
  return L.join('\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
