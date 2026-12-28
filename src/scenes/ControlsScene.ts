import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { CONTROLS } from '../config/balance';
import { clampSize, controlHitRadius, controlPosition, controlRadius, defaultLayout, overlaps, placeControl, type ControlId } from '../input/ControlLayout';
import { loadSettings, saveSettings, type Settings } from '../meta/Settings';
import { resolution, useScreenCamera, viewSize } from '../ui/view';
import { STICK_BASE_RADIUS, TEX } from '../world/Textures';

const LABELS: Record<ControlId, string> = { move: '移動', aim: 'エイム', reload: 'リロード' };
/** 固定できるスティックと、その設定項目 */
const FIXED_KEY = { move: 'fixedMoveStick', aim: 'fixedAimStick' } as const;

/**
 * 操作ボタンの配置設定。実際のプレイ画面と同じ位置・大きさで表示し、ドラッグで動かす。
 * 大きさは、触れて選んでから −＋ で変える。
 */
export class ControlsScene extends Phaser.Scene {
  private settings!: Settings;
  private refreshers: (() => void)[] = [];
  /** 大きさを変える対象。画面の並べ直しでも選び直さずに済むよう残す */
  private selected: ControlId = 'move';

  constructor() {
    super('Controls');
  }

  create(): void {
    this.settings = loadSettings();
    this.refreshers = [];
    this.cameras.main.setBackgroundColor('#0b0d10');
    useScreenCamera(this);
    const cx = viewSize(this).width / 2;

    this.text(cx, 26, '操作の配置設定', 16, '#e6edf3');
    this.button(cx - 195, 26, 130, '初期配置に戻す', 0x2a2f36, '#e6edf3', () => {
      this.settings.layout = defaultLayout();
      this.settings.fixedMoveStick = this.settings.fixedAimStick = false;
      this.changed();
    });
    this.button(cx + 195, 26, 130, '完了', 0xf2b532, '#0b0d10', () => this.scene.start('Menu'));
    this.toggle(cx - 188, 74, '移動を固定', 'move');
    this.toggle(cx - 14, 74, 'エイムを固定', 'aim');
    this.sizeStepper(cx + 171, 74);
    const note = this.text(cx, 108, '', 12, '#9aa4b2');
    this.refreshers.push(() => {
      const { width, height } = viewSize(this);
      const bad = overlaps(this.settings.layout, width, height);
      note
        .setText(bad ? 'リロードがスティックと重なっています' : 'ドラッグで移動。触れて選び、−＋で大きさを変える')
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
    const base = this.add.image(0, 0, TEX.base);
    const grab = new Phaser.Geom.Circle(base.width / 2, base.height / 2, 0);
    base.setInteractive(grab, Phaser.Geom.Circle.Contains);
    this.input.setDraggable(base);
    const label = this.text(0, 0, LABELS[id], id === 'reload' ? 12 : 18, '#ffffff');
    const ring = this.add.circle(0, 0, 1).setStrokeStyle(2, 0xf2b532);

    base.on(Phaser.Input.Events.POINTER_DOWN, () => {
      this.selected = id;
      this.refresh();
    });
    base.on(Phaser.Input.Events.GAMEOBJECT_DRAG, (_p: Phaser.Input.Pointer, x: number, y: number) => {
      const { width, height } = viewSize(this);
      placeControl(this.settings.layout, id, x, y, width, height);
      // 場所を決めて使いたいはずなので、動かしたスティックは固定に切り替える
      if (id !== 'reload') this.settings[FIXED_KEY[id]] = true;
      this.refresh();
    });
    base.on(Phaser.Input.Events.GAMEOBJECT_DRAG_END, () => saveSettings(this.settings));
    this.refreshers.push(() => {
      const { width, height } = viewSize(this);
      const p = controlPosition(this.settings.layout, id, width, height);
      const { layout } = this.settings;
      const r = controlRadius(layout, id);
      base.setPosition(p.x, p.y).setScale(r / STICK_BASE_RADIUS);
      // 小さいボタンも掴みやすいよう、触れる範囲はプレイ中の当たり判定に合わせる
      grab.radius = controlHitRadius(layout, id) / base.scale;
      ring.setPosition(p.x, p.y).setRadius(r + 4).setVisible(this.selected === id);
      label.setPosition(p.x, p.y);
    });
  }

  /** 選んでいるボタンの大きさを変える */
  private sizeStepper(x: number, y: number): void {
    this.add.rectangle(x, y, 188, 40, 0x1b1f26).setStrokeStyle(2, 0x3a414c).setDepth(1);
    const label = this.text(x, y, '', 14, '#e6edf3').setDepth(1);
    this.refreshers.push(() => label.setText(`${LABELS[this.selected]} ${Math.round(this.settings.layout[this.selected].size * 100)}%`));
    for (const sign of [-1, 1]) {
      const bx = x + sign * 72;
      const next = () => clampSize(this.settings.layout[this.selected].size + sign * CONTROLS.sizeStep);
      const bg = this.add.rectangle(bx, y, 44, 40, 0x2a2f36).setInteractive({ useHandCursor: true }).setDepth(1);
      const mark = this.text(bx, y, sign < 0 ? '−' : '＋', 20, '#e6edf3').setDepth(1);
      this.refreshers.push(() => mark.setAlpha(next() === this.settings.layout[this.selected].size ? 0.3 : 1));
      bg.on(Phaser.Input.Events.POINTER_DOWN, () => {
        playSfx(this, 'tap');
        this.settings.layout[this.selected].size = next();
        this.changed();
      });
    }
  }

  private toggle(x: number, y: number, text: string, id: keyof typeof FIXED_KEY): void {
    const key = FIXED_KEY[id];
    const bg = this.add.rectangle(x, y, 166, 40, 0x1b1f26).setInteractive({ useHandCursor: true }).setDepth(1);
    this.text(x - 24, y, text, 14, '#e6edf3').setDepth(1);
    const state = this.text(x + 57, y, '', 15, '#e6edf3').setDepth(1);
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
      .text(x, y, text, { resolution: resolution(), fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color })
      .setOrigin(0.5);
  }
}
