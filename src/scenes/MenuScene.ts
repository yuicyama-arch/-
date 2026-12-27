import Phaser from 'phaser';
import { loadSave } from '../meta/Save';
import { loadSettings, saveSettings } from '../meta/Settings';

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

    this.addStickToggle(width / 2, height * 0.74);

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

  /** 移動スティックを固定するかの切り替え */
  private addStickToggle(x: number, y: number): void {
    const settings = loadSettings();
    const text = (dx: number, size: number) =>
      this.add.text(x + dx, y, '', { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, color: '#e6edf3' }).setOrigin(0.5);
    const bg = this.add.rectangle(x, y, 260, 44, 0x1b1f26).setInteractive({ useHandCursor: true });
    text(-28, 15).setText('移動スティックを固定');
    const state = text(92, 16).setFontStyle('bold');
    const note = text(0, 12).setY(y + 34).setColor('#9aa4b2');

    const show = () => {
      const on = settings.fixedMoveStick;
      bg.setStrokeStyle(2, on ? 0xf2b532 : 0x3a414c);
      state.setText(on ? 'ON' : 'OFF').setColor(on ? '#f2b532' : '#9aa4b2');
      note.setText(on ? 'いつも同じ位置に出る' : '指を置いた場所に出る');
    };
    show();
    bg.on(Phaser.Input.Events.POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
      // 「画面のどこかをタップで開始」を発動させない
      ev.stopPropagation();
      settings.fixedMoveStick = !settings.fixedMoveStick;
      saveSettings(settings);
      show();
    });
  }
}
