import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';
import { hud } from './hud';
import { test } from './test';
import './creator';

// 1920x1080으로 그린다. 보이는 범위는 카메라 확대 배율로 정한다 (GameScene의 ZOOM, 보이는 범위 1280x720)
const game = new Phaser.Game({
  // 자동 테스트일 때는 화면을 그리지 않는다
  type: test.on ? Phaser.HEADLESS : Phaser.AUTO,
  parent: 'game',
  width: 1920,
  height: 1080,
  backgroundColor: '#0c0b12',
  pixelArt: true,
  roundPixels: true,
  physics: { default: 'arcade', arcade: { debug: false } },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [GameScene],
});

if (test.on) {
  // 자동 테스트: 실제 시간을 기다리지 않고 1/60초씩 최대한 빨리 게임을 진행시킨다
  hud.started = true;
  hud.hideOverlay();
  window.addEventListener('error', (e) => test.bug(`오류: ${e.message}`));
  game.events.once(Phaser.Core.Events.READY, () => {
    game.loop.sleep();
    const step = 1000 / 60;
    let now = 0;
    const tick = () => {
      for (let i = 0; i < 1500 && !test.done; i++) game.headlessStep((now += step), step);
      if (!test.done) setTimeout(tick, 0);
    };
    tick();
  });
}
