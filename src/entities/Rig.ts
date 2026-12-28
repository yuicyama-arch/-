import Phaser from 'phaser';
import { FEEL } from '../config/balance';

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Pose {
  /** 腕と銃を後ろへ引く長さ(反動・壁) */
  back?: number;
  /** 狙いからさらに腕を回す角度(ラジアン)。正で振り下ろす */
  swing?: number;
}

/**
 * 横から見たキャラの絵を、どの向きへも狙えるように組み立てる。
 * 体は左右の反転だけで立たせたまま、腕と銃を肩で回す。銃口は必ず、体の中心から狙った方向へ伸ばした線の上に来る
 * (弾は中心から飛ぶので、ずれると弾道と銃口が食い違って見える)。
 */
export class Rig {
  /** 右向きなら 1、左向きなら -1 */
  private side: 1 | -1 = 1;
  private stride = 0;

  constructor(
    private readonly body: Phaser.GameObjects.Sprite,
    private readonly arm: Phaser.GameObjects.Image,
    private readonly shoulder: Point,
    private readonly muzzle: Point,
    /** 腕と別の絵になっている銃 */
    private readonly gun?: Phaser.GameObjects.Image,
  ) {}

  /** 体を含むすべての絵 */
  get parts(): (Phaser.GameObjects.Sprite | Phaser.GameObjects.Image)[] {
    return this.gun ? [this.body, this.gun, this.arm] : [this.body, this.arm];
  }

  /** 体の中心から銃口までの距離 */
  reach(facing: number): number {
    return this.solve(facing).reach;
  }

  /** 進んだ距離に合わせて体を揺らす。止まると直立に戻る */
  walk(speed: number, dtMs: number): void {
    if (speed < 5) {
      this.stride = 0;
      this.body.rotation *= Math.exp(-dtMs / 60);
      return;
    }
    this.stride += (speed * dtMs) / 1000 / FEEL.walkStride;
    this.body.setRotation(Math.sin(this.stride * Math.PI * 2) * Phaser.Math.DegToRad(FEEL.walkSway));
  }

  /** 体の今の位置・大きさ・濃さに、腕と銃を合わせる */
  pose(facing: number, { back = 0, swing = 0 }: Pose = {}): void {
    const cos = Math.cos(facing);
    // 真上や真下を狙っている時に、左右へばたつかせない
    if (cos * this.side < -0.1) this.side = this.side === 1 ? -1 : 1;
    const left = this.side < 0;
    const { body, arm, gun, muzzle } = this;
    const { scale } = body;
    const angle = this.solve(facing).angle + swing * this.side;
    const x = body.x + this.shoulder.x * this.side * scale - cos * back;
    const y = body.y + this.shoulder.y * scale - Math.sin(facing) * back;
    body.setFlipX(left);
    arm.setPosition(x, y).setRotation(angle).setFlipY(left).setScale(scale).setAlpha(body.alpha);
    if (!gun) return;
    const my = muzzle.y * this.side;
    gun
      .setPosition(x + Math.cos(angle) * muzzle.x - Math.sin(angle) * my, y + Math.sin(angle) * muzzle.x + Math.cos(angle) * my)
      .setRotation(angle)
      .setFlipY(left)
      .setAlpha(body.alpha);
  }

  /** 銃口が狙いの線に乗る腕の角度と、その時の中心から銃口までの距離 */
  private solve(facing: number): { angle: number; reach: number } {
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    const sx = this.shoulder.x * this.side;
    const sy = this.shoulder.y;
    const length = Math.hypot(this.muzzle.x, this.muzzle.y);
    const off = Math.asin((cos * sy - sin * sx) / length);
    return {
      angle: facing - off - Math.atan2(this.muzzle.y * this.side, this.muzzle.x),
      reach: cos * sx + sin * sy + Math.cos(off) * length,
    };
  }
}
