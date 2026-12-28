import Phaser from 'phaser';
import { playSfx, soundFiles } from '../audio/sfx';
import { loadSave } from '../meta/Save';
import { loadSettings, saveSettings } from '../meta/Settings';
import { resolution, useScreenCamera, viewSize } from '../ui/view';
import { deploy } from './LoadoutScene';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0b0d10');
    useScreenCamera(this);
    this.render();
    // 縦持ちで開いてから横にしても、崩れないように並べ直す
    this.scale.on(Phaser.Scale.Events.RESIZE, this.render, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, this.render, this));

    this.input.once(Phaser.Input.Events.POINTER_DOWN, () => {
      // 全画面への切り替えで並べ直しが走らないよう、先に外す
      this.scale.off(Phaser.Scale.Events.RESIZE, this.render, this);
      // Android Chrome 等で全画面にする(iOS Safari は非対応なので失敗は無視)
      if (this.scale.fullscreen.available && !this.scale.isFullscreen) {
        try {
          this.scale.startFullscreen();
        } catch {
          /* noop */
        }
      }
      if (loadSave().tutorialDone) {
        playSfx(this, 'tap');
        this.scene.start('Loadout');
      } else {
        deploy(this);
      }
    });
  }

  private render(): void {
    this.tweens.killAll();
    this.children.removeAll(true);
    const { width, height } = viewSize(this);
    const cx = width / 2;
    const save = loadSave();
    const settings = loadSettings();

    this.text(cx, height * 0.3, 'SCRAP RAID', 48, '#f2b532').setFontStyle('bold');
    const tap = this.text(cx, height * 0.53, 'TAP TO START', 22, '#e6edf3');
    this.tweens.add({ targets: tap, alpha: 0.3, duration: 700, yoyo: true, repeat: -1 });
    this.text(cx, height - 24, `倉庫  スクラップ ${save.scrap}   設計図のかけら ${save.blueprint}`, 13, '#9aa4b2');

    const { ready, total } = soundFiles;
    this.text(cx, 18, `音源 ${ready}/${total}`, 12, ready === total ? '#6b7480' : '#ff6a55');

    const y = height * 0.75;
    this.button(cx - 135, y, 160, '操作の配置設定', () => this.scene.start('Controls'));
    this.button(cx + 10, y, 110, '遊び方', () => deploy(this, true));
    this.button(cx + 135, y, 120, settings.sound ? '音 ON' : '音 OFF', () => {
      settings.sound = !settings.sound;
      saveSettings(settings);
      this.sound.mute = !settings.sound;
      this.render();
    });
  }

  private text(x: number, y: number, text: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, { resolution: resolution(), fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, color }).setOrigin(0.5);
  }

  private button(x: number, y: number, w: number, text: string, onTap: () => void): void {
    const bg = this.add.rectangle(x, y, w, 44, 0x1b1f26).setStrokeStyle(2, 0x3a414c).setInteractive({ useHandCursor: true });
    this.text(x, y, text, 15, '#e6edf3');
    bg.on(Phaser.Input.Events.POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      // 「画面のどこかをタップで開始」を発動させない
      ev.stopPropagation();
      onTap();
      playSfx(this, 'tap');
    });
  }
}
