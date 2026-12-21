// 자동 시험: 빌드한 게임을 화면 없는 브라우저로 열어 기존 기능이 그대로 되는지 확인한다.
// 실행: npm test  (빌드 → 시험 → reports/autotest.md에 결과 저장)
// 처음 한 번은 playwright가 필요하다: npm i -D playwright && npx playwright install chromium
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 4179;
const results = [];
const check = (name, ok, info = '') => results.push({ name, ok: !!ok, info });

(async () => {
  const { preview } = await import('vite');
  const server = await preview({ root: path.join(__dirname, '..'), preview: { port: PORT, strictPort: true } });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (ms) => page.waitForTimeout(ms);

  try {
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.scene && window.scene.player);
    await page.getByText('시작', { exact: true }).click();
    await wait(200);
    // 적은 멈춰 두고 시험한다
    await ev(() => { const e = window.scene.foes.list[0]; e.restT = 999; e.st.speed = 0; });

    // ── 1. 줍기 (F) ──
    for (let i = 0; i < 2; i++) {
      await ev(() => { const s = window.scene, g = s.inv.ground[0]; s.player.setPosition(g.s.x - 4, g.s.y - 4); });
      await wait(150);
      await page.keyboard.press('f');
      await wait(150);
    }
    const bag = await ev(() => [...window.scene.inv.bag.equip]);
    check('줍기: F로 검과 방패를 주워 가방(장비)에 넣음', bag.includes('sword') && bag.includes('woodShield'), `가방 ${JSON.stringify(bag)}`);

    // ── 2. 인벤토리 (Tab, S, F) ──
    await page.keyboard.press('Tab'); await wait(100);
    const open = await ev(() => getComputedStyle(document.getElementById('inv')).display !== 'none');
    const view = await ev(() => ({
      cols: [...document.querySelectorAll('.invCol h2')].map((h) => h.textContent),
      slots: document.querySelectorAll('.invSlot').length,
      tabs: [...document.querySelectorAll('.invTab')].map((b) => b.textContent),
      cells: document.querySelectorAll('.invCell').length,
      body: document.getElementById('invBody').src.startsWith('data:image'),
    }));
    check('인벤토리 화면: 신체 상태 · 장비 · 가방 세 구역, 가방 갈래 장비 · 소모 · 기타', view.cols.join() === '신체 상태,장비,가방' && view.tabs.join() === '장비 2/6,소모 0/6,기타 0/8' && view.slots === 2 && view.cells === 6 && view.body, JSON.stringify(view));
    // 키보드로 고르면 바꿨을 때 달라지는 능력치가 보인다 (S S = 가방 첫 칸의 검)
    await page.keyboard.press('s'); await page.keyboard.press('s'); await wait(50);
    const cmp = await ev(() => document.getElementById('invCompare').innerText);
    check('비교: 검을 고르면 공격력 1 → 3이 보임', cmp.includes('검 장착') && cmp.includes('1 → 3'), cmp.replace(/\n/g, ' '));
    // A/D로 갈래 바꾸기
    await page.keyboard.press('d'); await wait(50);
    const tab2 = await ev(() => [document.querySelector('.invTab.on').textContent, document.querySelectorAll('.invCell').length]);
    await page.keyboard.press('a'); await wait(50);
    const tab1 = await ev(() => document.querySelector('.invTab.on').textContent);
    check('A/D로 가방 갈래 바꾸기', tab2[0] === '소모 0/6' && tab2[1] === 6 && tab1 === '장비 2/6', JSON.stringify([tab2, tab1]));
    await ev(() => window.scene.inv.select(0));
    for (let i = 0; i < 2; i++) { await page.keyboard.press('s'); await page.keyboard.press('s'); await page.keyboard.press('f'); await wait(80); }
    const eq = await ev(() => ({ ...window.scene.inv.equip }));
    await page.keyboard.press('Tab'); await wait(100);
    const closed = await ev(() => getComputedStyle(document.getElementById('inv')).display === 'none');
    check('인벤토리: Tab으로 열고 닫음', open && closed);
    check('인벤토리: 검은 오른손, 방패는 왼손에 장착', eq.right === 'sword' && eq.left === 'woodShield', JSON.stringify(eq));
    const char = await ev(() => document.getElementById('char').textContent);
    check('장착하면 캐릭터 표시가 바뀜', char.includes('검') && char.includes('나무 방패'), char);

    // 마우스: 장비 칸을 누르면 벗고, 가방 칸을 누르면 다시 장착
    await page.keyboard.press('Tab'); await wait(100);
    await page.locator('.invSlot').first().click(); await wait(50);
    const off = await ev(() => [window.scene.inv.equip.right, [...window.scene.inv.bag.equip]]);
    await page.locator('.invCell').first().click(); await wait(50);
    const on = await ev(() => [window.scene.inv.equip.right, window.scene.hand.id]);
    await page.keyboard.press('Tab'); await wait(100);
    check('마우스로 벗고 다시 장착', off[0] === null && off[1].includes('sword') && on[0] === 'sword' && on[1] === 'sword', JSON.stringify([off, on]));

    // 가방이 가득 차면 줍지 못하고 바닥에 남는다
    const fullBag = await ev(() => {
      const s = window.scene, inv = s.inv;
      inv.bag.equip = ['sword', 'sword', 'sword', 'sword', 'sword', 'sword'];
      inv.place('sword', s.player.x + 2, s.player.y + 2);
      const n = inv.ground.length; inv.pickUp();
      const r = [inv.bag.equip.length, inv.ground.length === n];
      inv.bag.equip = []; const g = inv.ground.pop(); g.s.destroy(); g.label.destroy();
      return r;
    });
    check('가방(장비) 6칸이 차면 줍지 못하고 바닥에 남음', fullBag[0] === 6 && fullBag[1], JSON.stringify(fullBag));

    // 여기부터는 게임 시계를 멈추고 한 단계씩 직접 돌린다 (결과가 매번 같게)
    await ev(() => window.scene.game.loop.sleep());

    // ── 3. 검 연속 베기 피해 ──
    const combo = await ev(() => {
      const s = window.scene, e = s.foes.list[0], out = [];
      e.hp = 1000; // 시험용 적은 체력이 무한이라 잠깐 숫자로 바꿔 잰다
      s.player.setPosition(e.s.x - 14, e.s.y); s.aim.set(1, 0);
      for (let i = 0; i < 3; i++) { const h = e.hp; s.combat.attack(); out.push(h - e.hp); s.combat.update(0.3); }
      e.hp = Infinity;
      return out;
    });
    check('검 3번 이어 베기 피해 3, 3, 4.5', JSON.stringify(combo) === '[3,3,4.5]', JSON.stringify(combo));

    // ── 3-1. 팔 피로 없음: 오래 베어도 피해와 간격이 그대로 ──
    const long = await ev(() => {
      const s = window.scene, e = s.foes.list[0]; e.hp = 1000;
      s.player.setPosition(e.s.x - 14, e.s.y); s.aim.set(1, 0); s.combat.reset();
      for (let i = 0; i < 60; i++) { s.combat.attack(); s.combat.update(0.3); }
      const h = e.hp; s.combat.reset(); s.combat.attack(); const d = h - e.hp; e.hp = Infinity;
      return [d, s.attackCd];
    });
    check('팔 피로 없음: 60번 벤 뒤에도 피해 3, 간격 0.55초', long[0] === 3 && Math.abs(long[1] - 0.55) < 1e-9, JSON.stringify(long));

    // ── 4. 검기 (Q 기술) ──
    const wave = await ev(() => {
      const s = window.scene, e = s.foes.list[0];
      s.player.setPosition(e.s.x - 60, e.s.y); s.aim.set(1, 0);
      e.hp = 1000; const h = e.hp; s.combat.useSkill('q');
      for (let i = 0; i < 60; i++) s.combat.update(1 / 60);
      const first = h - e.hp; s.combat.useSkill('q'); // 쿨타임 중이라 나가지 않아야 한다
      for (let i = 0; i < 60; i++) s.combat.update(1 / 60);
      const total = h - e.hp; e.hp = Infinity;
      return [first, total];
    });
    check('검기: 날아가서 한 번만 맞힘 (피해 2), 쿨타임 지키기', wave[0] === 2 && wave[1] === 2, JSON.stringify(wave));

    // ── 5. 적 범위 공격 3종: 안에 있으면 맞고, 밖이면 안 맞음 ──
    const area = await ev(() => {
      const s = window.scene, e = s.foes.list[0], pb = s.player.body, out = {};
      const eb = e.s.body;
      pb.reset(s.player.x, s.player.y); // 앞 시험에서 옮긴 자리를 판정 상자에도 맞춘다
      for (const a of e.def.attacks) {
        const r = [];
        for (const dist of [a.reach - 8, a.reach + 20]) {
          s.hp = 100; s.deadT = 0; s.blocking = false;
          pb.reset(eb.center.x + dist, eb.center.y - (pb.center.y - s.player.y)); // 발밑 가운데를 적과 같은 높이에
          e.state = 'windup'; e.atk = a; e.dur = 0.5; e.t = 0.49;
          e.ox = eb.center.x; e.oy = eb.center.y; e.dir = 0;
          s.foes.update(0.02);
          r.push(100 - s.hp);
        }
        out[a.id] = r;
      }
      e.state = 'chase'; e.restT = 999; s.hp = 100;
      return out;
    });
    for (const [id, r] of Object.entries(area)) check(`적 범위 공격 ${id}: 안 맞으면 10, 밖이면 0`, r[0] === 10 && r[1] === 0, JSON.stringify(r));

    // ── 6. 막기 (방패) ──
    const block = await ev(() => {
      const s = window.scene, pb = s.player.body, rnd = Math.random, out = {};
      s.aim.set(1, 0);
      const hit = (fx, blk, r) => { Math.random = () => r; s.blocking = blk; s.hp = 100; s.deadT = 0; s.hurt(10, pb.center.x + fx, pb.center.y); return 100 - s.hp; };
      out.front = hit(30, true, 0.9); out.perfect = hit(30, true, 0.1); out.back = hit(-30, true, 0.9); out.none = hit(30, false, 0.9);
      Math.random = rnd; s.blocking = false; s.hp = 100;
      return out;
    });
    check('막기: 앞에서 오면 10 → 4', block.front === 4, JSON.stringify(block));
    check('막기: 완전히 막으면 0', block.perfect === 0);
    check('막기: 뒤에서 오거나 안 막으면 그대로 10', block.back === 10 && block.none === 10);

    // ── 7. 쓰러짐과 제자리 부활 ──
    const dead = await ev(() => {
      const s = window.scene; s.hp = 100; s.deadT = 0; s.blocking = false;
      s.hurt(100); const down = [s.deadT > 0, s.player.angle];
      for (let i = 0; i < 100; i++) s.update(0, 20);
      return { down, after: [s.deadT <= 0, s.hp, s.player.angle] };
    });
    check('체력 0이면 쓰러졌다가 제자리에서 다시 일어남', dead.down[0] && Math.abs(dead.down[1]) === 90 && dead.after[0] && dead.after[1] === 100 && dead.after[2] === 0, JSON.stringify(dead));

    // ── 8. 구르기 이동 거리 ──
    const roll = await ev(() => {
      const s = window.scene, x0 = 20 * 16;
      s.player.body.reset(x0, 4 + 6 * 16); s.aim.set(1, 0); s.rollT = 0; s.rollCd = 0;
      const sx = s.player.x; s.wantRoll = true;
      const w = s.physics.world; let t = 1000;
      for (let i = 0; i < 30; i++) { t += 1000 / 60; s.update(t, 1000 / 60); w.update(t, 1000 / 60); w.postUpdate(); }
      return (s.player.x - sx) / 16;
    });
    check('구르기: 약 3~4칸 이동', roll > 3 && roll < 4.2, `${roll.toFixed(2)}칸`);

    check('게임 중 오류 없음', errors.length === 0, errors.join(' / '));
  } catch (e) {
    check('시험 실행', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' '));
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }

  const pass = results.filter((r) => r.ok).length;
  const lines = [
    '# 자동 시험 결과', '',
    `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · 통과 ${pass} / ${results.length}`, '',
    '| 결과 | 시험 | 값 |', '|---|---|---|',
    ...results.map((r) => `| ${r.ok ? '통과' : '**실패**'} | ${r.name} | ${r.info.replace(/\|/g, '/')} |`),
  ];
  fs.mkdirSync(path.join(__dirname, '../reports'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '../reports/autotest.md'), lines.join('\n') + '\n');
  for (const r of results) console.log(`${r.ok ? '통과' : '실패'}  ${r.name}${r.info ? `  (${r.info})` : ''}`);
  console.log(`\n통과 ${pass} / ${results.length}`);
  process.exit(pass === results.length ? 0 : 1);
})();
