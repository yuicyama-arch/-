import Phaser from 'phaser';
import { generateSfx, softenPeaks } from '../audio/sfx';
import { loadSettings } from '../meta/Settings';
import { generateTextures } from '../world/Textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    generateTextures(this);
    generateSfx(this);
    softenPeaks(this);
    this.sound.mute = !loadSettings().sound;
    this.scene.start('Menu');
  }
}
