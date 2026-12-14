import { AGES, ALT_NAMES, type Character, current, describe, JOBS, last, pointsLeft, setCharacter, TRAITS, WEAPONS, type AgeId, type JobId, type TraitId } from './character';
import { hud } from './hud';

// 캐릭터 만들기 창 (대기맵의 게시판에서 연다)
const $ = (id: string) => document.getElementById(id)!;
let draft: Character = { ...current, traits: [...current.traits] };
let onClose = () => {};

function render() {
  const left = pointsLeft(draft);
  $('cJobs').innerHTML = (Object.keys(JOBS) as JobId[]).map((id) => {
    const j = JOBS[id], w = WEAPONS[j.weapon];
    return `<button data-job="${id}" class="${draft.job === id ? 'on' : ''}"><b>${j.name}</b><small>${w.name} · 우클릭 ${ALT_NAMES[w.alt]}<br>${j.perk}<br>포인트 ${j.points}</small></button>`;
  }).join('');
  $('cAges').innerHTML = (Object.keys(AGES) as AgeId[]).map((id) =>
    `<button data-age="${id}" class="${draft.age === id ? 'on' : ''}"><b>${AGES[id].name}</b><small>${AGES[id].desc}</small></button>`).join('');
  $('cTraits').innerHTML = TRAITS.map((t) =>
    `<button data-trait="${t.id}" class="${draft.traits.includes(t.id) ? 'on' : ''} ${t.cost < 0 ? 'bad' : ''}"><b>${t.name} <i>${t.cost > 0 ? '-' : '+'}${Math.abs(t.cost)}</i></b><small>${t.desc}</small></button>`).join('');
  $('cPoints').textContent = `남은 포인트 ${left}`;
  $('cPoints').classList.toggle('neg', left < 0);
  ($('cOk') as HTMLButtonElement).disabled = left < 0;
  ($('cLast') as HTMLButtonElement).disabled = !last;
}

$('creator').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.dataset.job) draft.job = b.dataset.job as JobId;
  if (b.dataset.age) draft.age = b.dataset.age as AgeId;
  if (b.dataset.trait) {
    const t = b.dataset.trait as TraitId;
    draft.traits = draft.traits.includes(t) ? draft.traits.filter((x) => x !== t) : [...draft.traits, t];
  }
  if (b.id === 'cLast' && last) draft = { ...last, traits: [...last.traits] };
  if (b.id === 'cOk') {
    setCharacter(draft);
    hud.toast(`캐릭터: ${describe(draft)}`);
    return close();
  }
  if (b.id === 'cCancel') return close();
  render();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && hud.paused) close();
});

export function openCreator(done: () => void) {
  draft = { ...current, traits: [...current.traits] };
  onClose = done;
  hud.paused = true;
  render();
  $('creator').style.display = 'flex';
}

function close() {
  $('creator').style.display = 'none';
  hud.paused = false;
  onClose();
}
