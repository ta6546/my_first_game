// 화면 위 글자와 버튼은 HTML로 그린다 (도트 화면을 키워도 한글이 또렷하게 보이도록).
const $ = (id: string) => document.getElementById(id)!;

export interface InvRow {
  head: string; // 왼쪽 작은 글자 (무기 / 가방)
  name: string;
  empty?: boolean; // 비어 있는 칸 (고를 수 없음)
}

export const hud = {
  auto: false,
  started: false,
  invOpen: false,

  /** 인벤토리: 장비창 + 가방. sel은 고른 줄, onPick은 마우스로 누른 줄 */
  showInv(rows: InvRow[], sel: number, onPick: (i: number) => void) {
    hud.invOpen = true;
    $('inv').style.display = 'flex';
    const list = $('invList');
    list.innerHTML = '';
    rows.forEach((r, i) => {
      const b = document.createElement('button');
      b.className = 'invRow' + (i === sel ? ' sel' : '') + (r.empty ? ' empty' : '');
      b.disabled = !!r.empty;
      b.innerHTML = `<span class="h">${r.head}</span><span>${r.name}</span>`;
      b.addEventListener('click', () => onPick(i));
      list.appendChild(b);
    });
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
