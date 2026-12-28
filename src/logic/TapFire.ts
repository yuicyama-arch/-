import { CONTROLS } from '../config/balance';

/**
 * 指を離した後に撃つ1発の状態。タップ(オートエイム)と、ためて撃つ武器で使う。
 * 連射間隔などですぐ撃てない時は、撃てるようになるまで待つ。
 */
export class TapFire<T extends { readonly alive: boolean }> {
  /** 狙う相手。いなければ、向いている方向へ撃つ */
  target: T | null = null;
  active = false;
  private waitMs = 0;

  start(target: T | null): void {
    this.target = target;
    this.active = true;
    this.waitMs = 0;
  }

  /** 撃った時と、撃つのをやめる時に呼ぶ */
  end(): void {
    this.active = false;
    this.target = null;
  }

  /** 撃つ前に毎フレーム呼ぶ */
  step(dtMs: number): void {
    if (!this.active) return;
    this.waitMs += dtMs;
    // リロード中などで撃てないまま時間が経ったら、忘れた頃に撃たないよう取り消す
    if (this.waitMs > CONTROLS.tapFireTimeoutMs || this.target?.alive === false) this.end();
  }
}
