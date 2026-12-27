import { CONTROLS } from '../config/balance';

/**
 * タップ射撃(オートエイム)の状態。1回のタップで決まった発数を撃ち切る。
 * 狙う相手は最初に決めたら変えず、倒した時点で撃ち終える(弾の無駄撃ちを防ぐ)。
 */
export class TapFire<T extends { readonly alive: boolean }> {
  target: T | null = null;
  private left = 0;
  private waitMs = 0;
  private hadTarget = false;

  get active(): boolean {
    return this.left > 0;
  }

  /** target がいなければ、向いている方向へ1発だけ撃つ */
  start(target: T | null, shots: number): void {
    this.target = target;
    this.hadTarget = target !== null;
    this.left = target ? shots : 1;
    this.waitMs = 0;
  }

  cancel(): void {
    this.left = 0;
    this.target = null;
  }

  /** 撃つ前に毎フレーム呼ぶ */
  step(dtMs: number): void {
    if (!this.active) return;
    this.waitMs += dtMs;
    // リロード中などで撃てないまま時間が経ったら、忘れた頃に撃たないよう取り消す
    if (this.waitMs > CONTROLS.tapFireTimeoutMs || (this.hadTarget && !this.target?.alive)) this.cancel();
  }

  onShots(count: number): void {
    if (count === 0 || !this.active) return;
    this.waitMs = 0;
    this.left -= count;
    if (this.left <= 0) this.cancel();
  }
}
