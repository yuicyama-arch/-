import Phaser from 'phaser';
import { generateSfx } from '../audio/sfx';
import { generateTextures } from '../world/Textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    generateTextures(this);
    generateSfx(this);
    this.scene.start('Menu');
  }
}
