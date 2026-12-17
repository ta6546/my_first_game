// 화면 위 글자와 버튼은 HTML로 그린다 (도트 화면을 키워도 한글이 또렷하게 보이도록).
const $ = (id: string) => document.getElementById(id)!;

export const hud = {
  auto: false,
  started: false,

  setHp(hp: number, max: number) {
    $('hp').innerHTML = Array.from({ length: max }, (_, i) => `<i class="${i < hp ? 'on' : ''}"></i>`).join('');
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
