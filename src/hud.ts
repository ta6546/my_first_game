// 화면 위 글자와 버튼은 HTML로 그린다 (도트 화면을 키워도 한글이 또렷하게 보이도록).
const $ = (id: string) => document.getElementById(id)!;

export const hud = {
  auto: false,
  started: false,
  paused: false, // 캐릭터 만들기 창이 열려 있으면 게임을 멈춘다
  onRestart: () => {},

  setHp(hp: number, max: number) {
    $('hp').innerHTML = Array.from({ length: max }, (_, i) => `<i class="${i < hp ? 'on' : ''}"></i>`).join('');
  },
  setRoom(n: number, boss = false) {
    $('room').textContent = n <= 0 ? '거점' : boss ? '1층 · 보스' : `1층 · 방 ${n}`;
  },
  setBoss(name: string | null, ratio = 1) {
    $('boss').style.display = name ? 'flex' : 'none';
    if (!name) return;
    $('bossName').textContent = name;
    ($('bossBar').firstElementChild as HTMLElement).style.width = `${Math.max(0, ratio) * 100}%`;
  },
  setLeft(n: number) {
    $('left').textContent = n > 0 ? `남은 적 ${n}` : '문이 열렸다';
    $('left').style.display = n >= 0 ? '' : 'none';
  },
  setChar(text: string) {
    $('char').textContent = text;
  },
  setPrompt(text: string | null) {
    $('prompt').textContent = text ?? '';
    $('prompt').style.display = text ? 'block' : 'none';
  },
  setBot(label: string | null) {
    $('bot').textContent = label ? `봇: ${label}` : 'B 봇';
    $('bot').classList.toggle('on', !!label);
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
  /** 한 판이 끝났다 (죽음 또는 클리어). 버튼이나 R로 거점에 돌아간다 */
  showEnd(title: string, text: string) {
    $('ovTitle').textContent = title;
    $('ovText').innerHTML = text;
    $('ovHelp').style.display = 'none';
    $('ovBtn').textContent = '거점으로 (R)';
    $('overlay').dataset.end = '1';
    $('overlay').style.display = 'flex';
  },
  hideOverlay() {
    $('overlay').style.display = 'none';
  },
};

$('ovBtn').addEventListener('click', () => {
  hud.hideOverlay();
  if ($('overlay').dataset.end) {
    delete $('overlay').dataset.end;
    hud.onRestart();
  }
  hud.started = true;
});
