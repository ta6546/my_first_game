import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';

// 1920x1080으로 그린다. 보이는 범위는 카메라 확대 배율로 정한다 (GameScene의 ZOOM, 보이는 범위 1280x720)
new Phaser.Game({
  type: Phaser.AUTO,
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
