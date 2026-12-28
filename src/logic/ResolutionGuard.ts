import { RENDER } from '../config/balance';

/**
 * 描画が追いつかない端末で、画面の細かさを1段ずつ落とす判断。
 * - 平均ではなく中央の値で見る。スクリーンショットや通知での一瞬の引っかかりを、重いと取り違えないため
 * - 落としても速くならなければ、原因は細かさではない(省電力モードの 30fps など)ので、元に戻して二度と変えない
 * - 落とした後に余裕が続けば戻してみる。また重くなったら、落としたままにする(行き来を繰り返さない)
 */
export class ResolutionGuard {
  private samples: number[] = [];
  private elapsed = 0;
  private before: { res: number; frameMs: number } | null = null;
  private done = false;
  private calmMs = 0;
  private raised = false;
  private keepLow = false;

  /** max は、この端末での一番細かい値 */
  constructor(private readonly max: number) {}

  /** 1フレームごとに呼ぶ。細かさを変えるべき時だけ、新しい値を返す */
  step(frameMs: number, res: number): number | null {
    // タブの切り替えや読み込みでの大きな途切れは数えない
    if (this.done || frameMs > RENDER.ignoreFrameMs) return null;
    this.samples.push(frameMs);
    this.elapsed += frameMs;
    if (this.elapsed < RENDER.sampleMs) return null;
    const mid = this.samples.sort((a, b) => a - b)[this.samples.length >> 1];
    const span = this.elapsed;
    this.samples = [];
    this.elapsed = 0;

    if (this.before && mid > this.before.frameMs * RENDER.worthRatio) {
      this.done = true;
      return this.before.res;
    }
    this.before = null;

    if (mid > RENDER.slowFrameMs) {
      this.calmMs = 0;
      const lower = RENDER.steps.find((s) => s < res);
      if (lower === undefined) return null;
      this.keepLow = this.raised;
      this.before = { res, frameMs: mid };
      return lower;
    }
    this.calmMs = mid <= RENDER.fastFrameMs ? this.calmMs + span : 0;
    if (res >= this.max || this.keepLow || this.calmMs < RENDER.raiseAfterMs) return null;
    this.calmMs = 0;
    this.raised = true;
    return Math.min(this.max, ...RENDER.steps.filter((s) => s > res));
  }
}
