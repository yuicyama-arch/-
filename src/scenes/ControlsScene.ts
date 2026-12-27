import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { CONTROLS } from '../config/balance';
import { controlPosition, controlRadius, defaultLayout, overlaps, placeControl, type ControlId } from '../input/ControlLayout';
import { loadSettings, saveSettings, type Settings } from '../meta/Settings';
import { STICK_BASE_RADIUS, TEX } from '../world/Textures';

const LABELS: Record<ControlId, string> = { move: '移動', aim: 'エイム', reload: 'リロード' };
/** 固定できるスティックと、その設定項目 */
const FIXED_KEY = { move: 'fixedMoveStick', aim: 'fixedAimStick' } as const;

/**
 * 操作ボタンの配置設定。実際のプレイ画面と同じ位置・大きさで表示し、ドラッグで動かす。
 */
export class ControlsScene extends Phaser.Scene {
  private settings!: Settings;
  private refreshers: (() => void)[] = [];

  constructor() {
    super('Controls');
  }

  create(): void {
    this.settings = loadSettings();
    this.refreshers = [];
    this.cameras.main.setBackgroundColor('#0b0d10');
    const cx = this.scale.width / 2;

    this.text(cx, 26, 'ドラッグで配置を変える', 16, '#e6edf3');
    this.button(cx - 195, 26, 130, '初期配置に戻す', 0x2a2f36, '#e6edf3', () => {
      this.settings.layout = defaultLayout();
      this.settings.fixedMoveStick = this.settings.fixedAimStick = false;
      this.changed();
    });
    this.button(cx + 195, 26, 130, '完了', 0xf2b532, '#0b0d10', () => this.scene.start('Menu'));
    this.toggle(cx - 112, 74, '移動を固定', 'move');
    this.toggle(cx + 112, 74, 'エイムを固定', 'aim');
    const note = this.text(cx, 108, '', 12, '#9aa4b2');
    this.refreshers.push(() => {
      const bad = overlaps(this.settings.layout, this.scale.width, this.scale.height);
      note
        .setText(bad ? 'リロードがスティックと重なっています' : '固定 ON: いつもその位置 / OFF: 指を置いた場所に出る')
        .setColor(bad ? '#ff6a55' : '#9aa4b2');
    });

    for (const id of ['move', 'aim', 'reload'] as const) this.addControl(id);
    this.refresh();

    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this));
  }

  /** 画面の大きさが変わったら、ボタン類ごと並べ直す */
  private onResize(): void {
    this.scene.restart();
  }

  private addControl(id: ControlId): void {
    const r = controlRadius(id);
    const base = this.add.image(0, 0, TEX.base).setScale(r / STICK_BASE_RADIUS);
    // 小さいボタンも掴みやすいよう、触れる範囲はプレイ中の当たり判定に合わせる
    const grab = (id === 'reload' ? CONTROLS.reloadButtonHitRadius : r) / base.scale;
    base.setInteractive(new Phaser.Geom.Circle(base.width / 2, base.height / 2, grab), Phaser.Geom.Circle.Contains);
    this.input.setDraggable(base);
    const label = this.text(0, 0, LABELS[id], id === 'reload' ? 12 : 18, '#ffffff');

    base.on(Phaser.Input.Events.GAMEOBJECT_DRAG, (_p: Phaser.Input.Pointer, x: number, y: number) => {
      placeControl(this.settings.layout, id, x, y, this.scale.width, this.scale.height);
      // 場所を決めて使いたいはずなので、動かしたスティックは固定に切り替える
      if (id !== 'reload') this.settings[FIXED_KEY[id]] = true;
      this.refresh();
    });
    base.on(Phaser.Input.Events.GAMEOBJECT_DRAG_END, () => saveSettings(this.settings));
    this.refreshers.push(() => {
      const p = controlPosition(this.settings.layout, id, this.scale.width, this.scale.height);
      base.setPosition(p.x, p.y);
      label.setPosition(p.x, p.y);
    });
  }

  private toggle(x: number, y: number, text: string, id: keyof typeof FIXED_KEY): void {
    const key = FIXED_KEY[id];
    const bg = this.add.rectangle(x, y, 210, 40, 0x1b1f26).setInteractive({ useHandCursor: true }).setDepth(1);
    this.text(x - 28, y, text, 15, '#e6edf3').setDepth(1);
    const state = this.text(x + 72, y, '', 16, '#e6edf3').setDepth(1);
    this.refreshers.push(() => {
      const on = this.settings[key];
      bg.setStrokeStyle(2, on ? 0xf2b532 : 0x3a414c);
      state.setText(on ? 'ON' : 'OFF').setColor(on ? '#f2b532' : '#9aa4b2');
    });
    bg.on(Phaser.Input.Events.POINTER_DOWN, () => {
      playSfx(this, 'tap');
      this.settings[key] = !this.settings[key];
      this.changed();
    });
  }

  private changed(): void {
    saveSettings(this.settings);
    this.refresh();
  }

  private refresh(): void {
    for (const f of this.refreshers) f();
  }

  private button(x: number, y: number, w: number, text: string, fill: number, color: string, onTap: () => void): void {
    this.add
      .rectangle(x, y, w, 38, fill)
      .setInteractive({ useHandCursor: true })
      .on(Phaser.Input.Events.POINTER_DOWN, () => {
        playSfx(this, 'tap');
        onTap();
      });
    this.text(x, y, text, 15, color);
  }

  private text(x: number, y: number, text: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color })
      .setOrigin(0.5);
  }
}
