import Phaser from 'phaser';
import { CONTROLS } from '../config/balance';
import { loadSettings } from '../meta/Settings';
import { viewSize } from '../ui/view';
import { controlPosition, type ControlId, type ControlLayout } from './ControlLayout';
import { VirtualStick } from './VirtualStick';

/**
 * ゲームロジックが読むだけの入力スナップショット。
 * 将来サーバー権威化する場合はこの構造体を送る想定。
 */
export interface ControlState {
  moveX: number;
  moveY: number;
  /** 0〜1 */
  moveMag: number;
  /** 右スティックがデッドゾーンを超えて傾いている */
  aiming: boolean;
  aimX: number;
  aimY: number;
  /** 右スティックを傾けている間 true(射撃トリガー)。離すと撃つ武器では常に false */
  firing: boolean;
  /** このフレームで右スティックがタップされた(オートエイム射撃) */
  aimTap: boolean;
  /** 右側に指を置いたまま動かしていない(離すと aimTap になる)。離すと撃つ武器の時だけ */
  aimHold: boolean;
  /** 右側に指を置いている。狙いを中心へ戻しても、離すまでは true のまま。離すと撃つ武器の時だけ */
  holding: boolean;
  /** 狙いをつけたまま指を離した。中心へ戻してから離した時は false(撃つのをやめられる)。離すと撃つ武器の時だけ */
  aimRelease: boolean;
}

/**
 * 画面左半分=移動スティック、右半分=照準スティック。
 * デスクトップ確認用に WASD/矢印キーも移動として受け付ける。
 */
export class TouchControls {
  private readonly settings = loadSettings();
  readonly left = new VirtualStick({
    followBase: CONTROLS.leftStickFollows && !this.settings.fixedMoveStick,
    size: this.settings.layout.move.size,
  });
  readonly right: VirtualStick;

  readonly state: ControlState = {
    moveX: 0,
    moveY: 0,
    moveMag: 0,
    aiming: false,
    aimX: 1,
    aimY: 0,
    firing: false,
    aimTap: false,
    aimHold: false,
    holding: false,
    aimRelease: false,
  };

  private keys?: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
  };

  /** fireOnRelease: 指を置いている間は撃たず、離すと撃つ */
  constructor(
    private readonly scene: Phaser.Scene,
    readonly fireOnRelease: boolean,
  ) {
    this.right = new VirtualStick({
      followBase: CONTROLS.rightStickFollows,
      size: this.settings.layout.aim.size,
      holdIsTap: fireOnRelease,
      center: fireOnRelease ? CONTROLS.releaseCenter : undefined,
    });
    // 同時タッチ: 左右スティック + 予備
    scene.input.addPointer(3);

    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUp, this);
    // GAME_OUT では離さない。どれか1本の指が画面の端からはみ出しただけで届くので、
    // 使うと、押したままの移動スティックまで切れて立ち止まってしまう
    scene.game.events.on(Phaser.Core.Events.HIDDEN, this.releaseAll, this);

    if (scene.input.keyboard) {
      const K = Phaser.Input.Keyboard.KeyCodes;
      this.keys = scene.input.keyboard.addKeys({
        up: K.UP,
        down: K.DOWN,
        left: K.LEFT,
        right: K.RIGHT,
        w: K.W,
        a: K.A,
        s: K.S,
        d: K.D,
      }) as NonNullable<typeof this.keys>;
    }

    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
  }

  private onDown(pointer: Phaser.Input.Pointer): void {
    const now = performance.now();
    const isLeft = pointer.x < this.scene.scale.width * CONTROLS.leftZoneRatio;
    const stick = isLeft ? this.left : this.right;
    if (stick.held) return;
    const fixed = isLeft ? this.settings.fixedMoveStick : this.settings.fixedAimStick;
    stick.claim(pointer, now, fixed ? this.position(isLeft ? 'move' : 'aim') : undefined);
  }

  /** 設定された配置での中心位置。固定しないスティックでは、指を置く目安になる */
  position(id: ControlId): { x: number; y: number } {
    const { width, height } = viewSize(this.scene);
    return controlPosition(this.settings.layout, id, width, height);
  }

  get layout(): ControlLayout {
    return this.settings.layout;
  }

  private onUp(pointer: Phaser.Input.Pointer): void {
    const now = performance.now();
    if (this.left.pointer === pointer) this.left.release(now);
    if (this.right.pointer === pointer) this.right.release(now);
  }

  /** 別のアプリへ移ると指を離した通知が届かないことがあるので、ここで離す */
  private releaseAll(): void {
    const now = performance.now();
    this.left.release(now, true);
    this.right.release(now, true);
  }

  update(): void {
    this.left.update();
    this.right.update();

    const s = this.state;

    // --- 移動 ---
    let mx = this.left.dirX * this.left.magnitude;
    let my = this.left.dirY * this.left.magnitude;
    if (!this.left.held && this.keys) {
      const k = this.keys;
      const kx = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
      const ky = (k.down.isDown || k.s.isDown ? 1 : 0) - (k.up.isDown || k.w.isDown ? 1 : 0);
      if (kx !== 0 || ky !== 0) {
        const len = Math.hypot(kx, ky);
        mx = kx / len;
        my = ky / len;
      }
    }
    const mag = Math.min(1, Math.hypot(mx, my));
    if (mag > 0) {
      s.moveX = mx / mag;
      s.moveY = my / mag;
      s.moveMag = CONTROLS.analogMoveSpeed ? mag : 1;
    } else {
      s.moveX = s.moveY = 0;
      s.moveMag = 0;
    }

    // --- 照準 ---
    const maybeTap = this.right.maybeTap(performance.now());
    // 固定時は置いた瞬間から傾き、長押し中は指がぶれる。タップでないと分かるまで向きを変えない
    s.aiming = this.right.active && !((this.settings.fixedAimStick || this.fireOnRelease) && maybeTap);
    if (s.aiming) {
      s.aimX = this.right.dirX;
      s.aimY = this.right.dirY;
    }
    // タップの指ぶれで、狙っていない方向へ撃たないようにする
    s.firing = !this.fireOnRelease && this.right.active && !maybeTap;
    s.aimTap = this.right.consumeTap();
    s.aimHold = this.fireOnRelease && maybeTap;
    s.holding = this.fireOnRelease && this.right.held;
    s.aimRelease = this.right.consumeTiltRelease() && this.fireOnRelease;
    this.left.consumeTap();
  }

  destroy(): void {
    const input = this.scene.input;
    input.off(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    input.off(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUp, this);
    this.scene.game.events.off(Phaser.Core.Events.HIDDEN, this.releaseAll, this);
  }
}
