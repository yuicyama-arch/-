import Phaser from 'phaser';
import { loadSfx, prepareSfx, softenPeaks } from '../audio/sfx';
import { paintFx, paintGate } from '../fx/paint';
import { loadSettings } from '../meta/Settings';
import { loadSkins } from '../world/bake';
import { generateTextures } from '../world/Textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    loadSkins(this);
    loadSfx(this);
  }

  create(): void {
    generateTextures(this);
    paintFx(this.textures);
    paintGate(this.textures);
    prepareSfx(this);
    softenPeaks(this);
    this.sound.mute = !loadSettings().sound;
    this.scene.start('Menu');
  }
}
