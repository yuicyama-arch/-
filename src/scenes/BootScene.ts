import Phaser from 'phaser';
import { loadSfx, prepareSfx, softenPeaks } from '../audio/sfx';
import { loadSettings } from '../meta/Settings';
import { generateTextures } from '../world/Textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    loadSfx(this);
  }

  create(): void {
    generateTextures(this);
    prepareSfx(this);
    softenPeaks(this);
    this.sound.mute = !loadSettings().sound;
    this.scene.start('Menu');
  }
}
