import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';

// 640x360으로 그리고 정수배로 키운다 (720p = 2배, 1080p = 3배, 1440p = 4배)
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 640,
  height: 360,
  backgroundColor: '#0c0b12',
  pixelArt: true,
  roundPixels: true,
  physics: { default: 'arcade', arcade: { debug: false } },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [GameScene],
});
