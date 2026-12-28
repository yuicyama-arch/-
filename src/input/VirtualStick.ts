import Phaser from 'phaser';
import { CONTROLS } from '../config/balance';
import { resolution } from '../ui/view';

/** 指の位置(見た目の px)。Phaser はキャンバスの画素で返す */
function fingerAt(p: Phaser.Input.Pointer): { x: number; y: number } {
  return { x: p.x / resolution(), y: p.y / resolution() };
}

export interface StickOptions {
  /** 指が可動半径を超えたらベースが追従する */
  followBase: boolean;
  /** 大きさ(倍率)。可動半径にかかる */
  size: number;
  /** 長押ししてから離しても、指を動かしていなければタップとして扱う */
  holdIsTap?: boolean;
  /** 傾きを入力なしとみなす、中心の円(可動半径に対する比率)。円から出さずに離せばタップになる。省略すると、狭い既定の範囲 */
  center?: number;
}

/**
 * 1本の仮想スティックの状態(ロジックのみ。描画は Hud 側)。
 * pointerdown で claim し、update で毎フレーム位置を読む(イベント待ちより遅延が少ない)。
 */
export class VirtualStick {
  /** 掴んでいるポインタ。null なら非アクティブ */
  pointer: Phaser.Input.Pointer | null = null;

  baseX = 0;
  baseY = 0;
  knobX = 0;
  knobY = 0;

  /** 正規化済みの入力方向(傾き 0 なら 0,0) */
  dirX = 0;
  dirY = 0;
  /** 傾き量 0〜1(デッドゾーン適用後) */
  magnitude = 0;
  /** デッドゾーンを超えて傾いている */
  get active(): boolean {
    return this.pointer !== null && this.magnitude > 0;
  }
  get held(): boolean {
    return this.pointer !== null;
  }

  /** まだタップかもしれない(離すまで射撃を待つ)。大きく動かせば即座に false になる */
  maybeTap(now: number): boolean {
    return this.held && this.looksLikeTap(now);
  }

  private looksLikeTap(now: number): boolean {
    return this.maxMove <= this.tapMove && (this.opts.holdIsTap === true || now - this.downTime <= CONTROLS.tapMaxMs);
  }

  private downTime = 0;
  private downX = 0;
  private downY = 0;
  private maxMove = 0;

  /** 直前の update で「タップ」として離された */
  tapped = false;
  /** 直前の update で、傾けたまま離された */
  releasedTilted = false;

  private readonly deadzone: number;
  private readonly tapMove: number;

  constructor(private readonly opts: StickOptions) {
    this.deadzone = opts.center ?? CONTROLS.deadzone;
    this.tapMove = opts.center === undefined ? CONTROLS.tapMaxMove : this.centerRadius;
  }

  /** 中心の円の半径(px) */
  get centerRadius(): number {
    return CONTROLS.stickRadius * this.opts.size * this.deadzone;
  }

  /** 一度傾けてから、中心へ戻している(このまま離すと撃たない) */
  get returned(): boolean {
    return this.held && this.magnitude === 0 && this.maxMove > this.tapMove;
  }

  /** base を省略すると、指を置いた場所が中心になる */
  claim(pointer: Phaser.Input.Pointer, now: number, base?: { x: number; y: number }): void {
    const at = fingerAt(pointer);
    base ??= at;
    this.pointer = pointer;
    this.baseX = this.knobX = base.x;
    this.baseY = this.knobY = base.y;
    this.downX = at.x;
    this.downY = at.y;
    this.downTime = now;
    this.maxMove = 0;
    this.dirX = this.dirY = 0;
    this.magnitude = 0;
    this.tapped = this.releasedTilted = false;
  }

  /** canceled: OS に操作を横取りされた時など、離しても撃たない */
  release(now: number, canceled = this.pointer?.wasCanceled ?? false): void {
    if (!this.pointer) return;
    this.tapped = !canceled && this.looksLikeTap(now);
    this.releasedTilted = !canceled && !this.tapped && this.magnitude > 0;
    this.pointer = null;
    this.dirX = this.dirY = 0;
    this.magnitude = 0;
  }

  /** 毎フレーム呼ぶ。tapped フラグはこの呼び出しの直前に release された時だけ true */
  update(): void {
    const p = this.pointer;
    if (!p) return;
    if (!p.isDown) {
      // pointerup を取りこぼした場合の保険
      this.release(performance.now());
      return;
    }

    const { x: px, y: py } = fingerAt(p);
    this.maxMove = Math.max(this.maxMove, Math.hypot(px - this.downX, py - this.downY));

    let dx = px - this.baseX;
    let dy = py - this.baseY;
    let dist = Math.hypot(dx, dy);
    const R = CONTROLS.stickRadius * this.opts.size;

    if (dist > R) {
      if (this.opts.followBase) {
        // ベースを指の方へ引きずる(ノブは常に縁)
        const over = dist - R;
        this.baseX += (dx / dist) * over;
        this.baseY += (dy / dist) * over;
        dx = px - this.baseX;
        dy = py - this.baseY;
        dist = R;
      } else {
        dx = (dx / dist) * R;
        dy = (dy / dist) * R;
        dist = R;
      }
    }

    this.knobX = this.baseX + dx;
    this.knobY = this.baseY + dy;

    const raw = dist / R;
    if (raw < this.deadzone) {
      this.dirX = this.dirY = 0;
      this.magnitude = 0;
    } else {
      this.dirX = dx / dist;
      this.dirY = dy / dist;
      this.magnitude = Math.min(1, (raw - this.deadzone) / (1 - this.deadzone));
    }
  }

  consumeTiltRelease(): boolean {
    const r = this.releasedTilted;
    this.releasedTilted = false;
    return r;
  }

  /** フレーム末に呼んで単発フラグを消す */
  consumeTap(): boolean {
    const t = this.tapped;
    this.tapped = false;
    return t;
  }
}
