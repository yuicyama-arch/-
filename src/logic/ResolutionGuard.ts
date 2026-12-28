import { RENDER } from '../config/balance';

/**
 * 描画が追いつかない端末で、画面の細かさを1段ずつ落とす判断。
 * 落としても速くならなければ、原因は細かさではない(省電力モードの 30fps など)ので、元に戻して二度と変えない。
 */
export class ResolutionGuard {
  private elapsed = 0;
  private frames = 0;
  private before: { res: number; frameMs: number } | null = null;
  private done = false;

  /** 1フレームごとに呼ぶ。細かさを変えるべき時だけ、新しい値を返す */
  step(frameMs: number, res: number): number | null {
    // タブの切り替えや読み込みでの大きな途切れは数えない
    if (this.done || frameMs > RENDER.ignoreFrameMs) return null;
    this.elapsed += frameMs;
    this.frames++;
    if (this.elapsed < RENDER.sampleMs) return null;
    const avg = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;

    if (this.before && avg > this.before.frameMs * RENDER.worthRatio) {
      this.done = true;
      return this.before.res;
    }
    this.before = null;
    if (avg <= RENDER.slowFrameMs || res <= 1) return null;
    this.before = { res, frameMs: avg };
    return Math.max(1, Math.ceil(res) - 1);
  }
}
