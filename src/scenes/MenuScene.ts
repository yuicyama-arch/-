import Phaser from 'phaser';
import { loadSave } from '../meta/Save';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create(): void {
    const { width, height } = this.scale;
    const save = loadSave();
    this.cameras.main.setBackgroundColor('#0b0d10');

    this.add
      .text(width / 2, height * 0.3, 'SCRAP RAID', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '48px',
        fontStyle: 'bold',
        color: '#f2b532',
      })
      .setOrigin(0.5);

    const tap = this.add
      .text(width / 2, height * 0.53, 'TAP TO START', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '22px',
        color: '#e6edf3',
      })
      .setOrigin(0.5);
    this.tweens.add({ targets: tap, alpha: 0.3, duration: 700, yoyo: true, repeat: -1 });

    this.add
      .text(width / 2, height - 24, `倉庫  スクラップ ${save.scrap}   設計図のかけら ${save.blueprint}`, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        color: '#9aa4b2',
      })
      .setOrigin(0.5);

    this.addControlsButton(width / 2, height * 0.75);

    this.input.once(Phaser.Input.Events.POINTER_DOWN, () => {
      // Android Chrome 等で全画面にする(iOS Safari は非対応なので失敗は無視)
      if (this.scale.fullscreen.available && !this.scale.isFullscreen) {
        try {
          this.scale.startFullscreen();
        } catch {
          /* noop */
        }
      }
      this.scene.start('Loadout');
    });
  }

  private addControlsButton(x: number, y: number): void {
    const bg = this.add.rectangle(x, y, 200, 44, 0x1b1f26).setStrokeStyle(2, 0x3a414c).setInteractive({ useHandCursor: true });
    this.add.text(x, y, '操作の配置設定', { fontFamily: 'system-ui, sans-serif', fontSize: '15px', color: '#e6edf3' }).setOrigin(0.5);
    bg.on(Phaser.Input.Events.POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      // 「画面のどこかをタップで開始」を発動させない
      ev.stopPropagation();
      this.scene.start('Controls');
    });
  }
}
