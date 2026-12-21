// 화면 위 글자와 버튼은 HTML로 그린다 (도트 화면을 키워도 한글이 또렷하게 보이도록).
const $ = (id: string) => document.getElementById(id)!;

/** 인벤토리 화면의 한 칸 */
export interface InvCell {
  name?: string; // 비어 있으면 없음
  icon?: string; // 그림 (data URL)
}

/** 인벤토리 화면 (Tab): 신체 상태 · 장비창 · 가방 세 구역 */
export interface InvView {
  body: string; // 몸 그림 (data URL)
  slots: { head: string; cell: InvCell }[]; // 장비창
  tabs: { name: string; used: number; max: number }[]; // 가방 갈래
  tab: number;
  bag: InvCell[]; // 지금 갈래의 칸 (한도만큼)
  sel: number; // 고른 칸: 장비창 칸이 먼저, 그다음 가방 칸
}

export interface InvHandlers {
  pick(i: number): void; // 칸을 눌렀다
  hover(i: number): void; // 칸 위에 마우스를 올렸다
  tab(t: number): void; // 갈래를 눌렀다
}

const cellHtml = (c: InvCell) =>
  c.name ? `${c.icon ? `<img src="${c.icon}" alt="">` : ''}<span>${c.name}</span>` : '<span class="none">비어 있음</span>';

export const hud = {
  auto: false,
  started: false,
  invOpen: false,

  /** 인벤토리 화면을 그린다 */
  showInv(v: InvView, on: InvHandlers) {
    hud.invOpen = true;
    $('inv').style.display = 'flex';
    ($('invBody') as HTMLImageElement).src = v.body;
    const cells: HTMLElement[] = [];
    const mk = (parent: HTMLElement, cls: string, html: string, i: number, empty: boolean) => {
      const b = document.createElement('button');
      b.className = cls + (empty ? ' empty' : '');
      b.innerHTML = html;
      b.addEventListener('click', () => on.pick(i));
      b.addEventListener('mouseenter', () => on.hover(i));
      parent.appendChild(b);
      cells.push(b);
    };
    const slots = $('invSlots');
    slots.innerHTML = '';
    v.slots.forEach((s, i) => mk(slots, 'invSlot', `<span class="h">${s.head}</span>${cellHtml(s.cell)}`, i, !s.cell.name));
    const tabs = $('invTabs');
    tabs.innerHTML = '';
    v.tabs.forEach((t, i) => {
      const b = document.createElement('button');
      b.className = 'invTab' + (i === v.tab ? ' on' : '');
      b.textContent = `${t.name} ${t.used}/${t.max}`;
      b.addEventListener('click', () => on.tab(i));
      tabs.appendChild(b);
    });
    const bag = $('invBag');
    bag.innerHTML = '';
    v.bag.forEach((c, i) => mk(bag, 'invCell', cellHtml(c), v.slots.length + i, !c.name));
    hud.invCells = cells;
    hud.selInv(v.sel);
  },
  invCells: [] as HTMLElement[],
  /** 고른 칸 표시만 바꾼다 (다시 그리지 않음) */
  selInv(i: number) {
    hud.invCells.forEach((c, k) => c.classList.toggle('sel', k === i));
  },
  /** 바꿨을 때 달라지는 능력치. lines가 비면 안내 글 */
  setCompare(title: string, lines: { label: string; from: string; to: string; up: boolean }[]) {
    $('invCompare').innerHTML = title
      ? `<b>${title}</b>` + (lines.length
        ? lines.map((l) => `<div><span>${l.label}</span><span>${l.from} → ${l.to} <i class="${l.up ? 'up' : 'down'}">${l.up ? '▲' : '▼'}</i></span></div>`).join('')
        : '<div class="dim">달라지는 능력치 없음</div>')
      : '<div class="dim">아이템을 고르면 바뀌는 능력치가 보여요</div>';
  },
  hideInv() {
    hud.invOpen = false;
    $('inv').style.display = 'none';
  },

  /** 체력 막대: 지금 체력 / 최대 체력 (%). base는 부상 전 최대 체력이고, 부상으로 막힌 부분은 막대 오른쪽에 어둡게 */
  setHp(hp: number, max: number, base = max) {
    const cur = Math.max(0, Math.round(hp)), m = Math.round(max);
    const bar = $('hpBar');
    (bar.querySelector('.fill') as HTMLElement).style.width = `${(cur / base) * 100}%`;
    (bar.querySelector('.lost') as HTMLElement).style.width = `${((base - m) / base) * 100}%`;
    $('hpText').textContent = `${cur} / ${m} (${Math.round((cur / m) * 100)}%)`;
    $('hp').setAttribute('aria-label', `체력 ${cur} / ${m}`);
  },
  setChar(text: string) {
    $('char').textContent = text;
  },
  setAuto(on: boolean) {
    hud.auto = on;
    $('auto').classList.toggle('on', on);
  },
  toast(text: string) {
    const d = document.createElement('div');
    d.textContent = text;
    $('toasts').appendChild(d);
    while ($('toasts').children.length > 3) $('toasts').firstElementChild!.remove();
    setTimeout(() => d.classList.add('out'), 1200);
    setTimeout(() => d.remove(), 1700);
  },
  hideOverlay() {
    $('overlay').style.display = 'none';
  },
};

$('room').textContent = '거점';
$('ovBtn').addEventListener('click', () => {
  hud.hideOverlay();
  hud.started = true;
});
