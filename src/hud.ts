// 화면 위 글자와 버튼은 HTML로 그린다 (도트 화면을 키워도 한글이 또렷하게 보이도록).
const $ = (id: string) => document.getElementById(id)!;

export const hud = {
  auto: false,
  started: false,
  onRestart: () => {},

  setHp(hp: number, max: number) {
    $('hp').innerHTML = Array.from({ length: max }, (_, i) => `<i class="${i < hp ? 'on' : ''}"></i>`).join('');
  },
  setRoom(n: number) {
    $('room').textContent = `방 ${n}`;
  },
  setLeft(n: number) {
    $('left').textContent = n > 0 ? `남은 적 ${n}` : '문이 열렸다';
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
  showDeath(room: number) {
    $('ovTitle').textContent = '사망';
    $('ovText').textContent = `방 ${room}에서 쓰러졌다. 부활은 없다.`;
    $('ovBtn').textContent = '처음부터 (R)';
    $('overlay').style.display = 'flex';
  },
  hideOverlay() {
    $('overlay').style.display = 'none';
  },
};

$('ovBtn').addEventListener('click', () => {
  hud.hideOverlay();
  if ($('ovTitle').textContent === '사망') hud.onRestart();
  hud.started = true;
});
