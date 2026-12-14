import Phaser from 'phaser';

// 에셋(이미지, 사운드)을 불러오는 장면. 지금은 비어 있고 바로 다음 장면으로 넘어간다.
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    // 나중에 this.load.image(...), this.load.audio(...) 등을 여기에 추가한다.
  }

  create() {
    this.scene.start('Test');
  }
}
