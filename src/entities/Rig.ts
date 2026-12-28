import Phaser from 'phaser';
import { GAIT, RIGS, type RigKind } from '../config/balance';
import { rigTex, TEX } from '../world/Textures';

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

type Part = Phaser.GameObjects.Image;

interface Leg {
  readonly boot: Part;
  readonly thigh: Part;
  readonly shin: Part;
}

/** 奥の脚は暗くして、手前の脚と見分けられるようにする */
const FAR_TINT = 0x969696;

const { Linear: lerp, DegToRad } = Phaser.Math;

/**
 * 横から見たキャラの絵を、部品ごとに動かして組み立てる。
 * - 腕と銃は肩で回す。銃口は必ず、体の中心から狙った方向へ伸ばした線の上に来る
 *   (弾は中心から飛ぶので、ずれると弾道と銃口が食い違って見える)。体が揺れても腕は揺らさない
 * - 脚は、足の置き場所を先に決めて、膝の曲がりを逆算する
 * 当たり判定を持つスプライト(host)には足元の影だけを描き、部品はその位置・大きさ・濃さに合わせる。
 */
export class Rig {
  /** 影を除くすべての絵。奥から手前の順 */
  readonly parts: Part[];

  private readonly spec: (typeof RIGS)[RigKind];
  private readonly far: Leg;
  private readonly near: Leg;
  private readonly torso: Part;
  private readonly arm: Part;
  private readonly gun?: Part;
  private readonly scarf?: Part;
  private readonly muzzle: Point;

  /** 右向きなら 1、左向きなら -1 */
  private side: 1 | -1 = 1;
  /** 走りの1周期の中の位置(0〜1) */
  private phase = Math.random();
  /** 構え(0)から走り(1)への移り具合 */
  private moving = 0;
  /** 歩幅の割合。遅いほど小さい */
  private stride = 0;
  private lean = 0;
  private scarfAngle = 0;
  private timeMs = Math.random() * 1000;

  constructor(
    layer: Phaser.GameObjects.Layer,
    private readonly host: Phaser.GameObjects.Sprite,
    kind: RigKind,
    /** 腕と別の絵になっている銃 */
    gun?: { texture: string; length: number },
  ) {
    this.spec = RIGS[kind];
    this.muzzle = gun ? { x: gun.length, y: this.spec.muzzle.y } : this.spec.muzzle;
    const tex = rigTex(kind);
    const add = (key: string): Part => host.scene.add.image(host.x, host.y, key);
    const leg = (): Leg => ({ boot: add(tex.boot), thigh: add(tex.thigh), shin: add(tex.shin) });
    this.far = leg();
    this.near = leg();
    if (kind === 'player') this.scarf = add(TEX.playerScarf);
    this.torso = add(tex.torso);
    if (gun) this.gun = add(gun.texture).setOrigin(1, 0.5);
    this.arm = add(tex.arm);

    const { far, near } = this;
    const order = [far.boot, far.thigh, far.shin, near.boot, near.thigh, near.shin, this.scarf, this.torso, this.gun, this.arm];
    this.parts = order.filter((p) => p !== undefined);
    layer.add(this.parts);
    this.clearTint();
  }

  /** 体の中心から銃口までの距離 */
  reach(facing: number): number {
    return this.solve(facing).reach;
  }

  setDepth(depth: number): void {
    this.host.setDepth(depth);
    this.parts.forEach((p, i) => p.setDepth(depth + (i + 1) * 1e-6));
  }

  clearTint(): void {
    for (const p of this.parts) p.clearTint();
    for (const p of Object.values(this.far)) p.setTint(FAR_TINT);
  }

  /** 進む速さと向きに合わせて、脚と体の動きを進める */
  walk(vx: number, vy: number, dtMs: number): void {
    const speed = Math.hypot(vx, vy);
    const moving = speed > GAIT.minSpeed;
    const pace = Math.min(1, speed / GAIT.runSpeed);
    const ease = 1 - Math.exp(-dtMs / GAIT.easeMs);
    const along = moving ? vx / speed : 0;
    this.timeMs += dtMs;
    this.moving = lerp(this.moving, moving ? 1 : 0, ease);
    if (moving) {
      // 向きと逆へ下がる時は、逆回しで後ずさりに見せる
      const dir = along * this.side < -0.2 ? -1 : 1;
      this.phase = Phaser.Math.Wrap(this.phase + (dir * speed * dtMs) / 1000 / lerp(GAIT.walkCycle, GAIT.runCycle, pace), 0, 1);
      // 上下に動く時は足が横へ滑って見えるので、歩幅を詰める
      this.stride = lerp(this.stride, lerp(GAIT.walkStride, GAIT.runStride, pace) * lerp(GAIT.verticalStride, 1, Math.abs(along)), ease);
    }
    this.lean = lerp(this.lean, DegToRad(GAIT.lean) * pace * along, ease);

    if (this.scarf) {
      // 風と重さの釣り合う向きへなびく。絵は真後ろへなびいた形なので、そこからの角度にする
      const limit = DegToRad(GAIT.scarfSwing);
      const wx = Math.min(-0.15, (-vx * this.side) / GAIT.runSpeed - 0.35);
      const wy = -vy / GAIT.runSpeed + 0.3;
      const target = Phaser.Math.Clamp(Phaser.Math.Angle.Wrap(Math.atan2(wy, wx) - Math.PI), -limit, limit);
      this.scarfAngle = lerp(this.scarfAngle, target, 1 - Math.exp(-dtMs / GAIT.scarfEaseMs));
    }
  }

  /** host の今の位置・大きさ・濃さに、すべての部品を合わせる */
  pose(facing: number, { back = 0, swing = 0 }: Pose = {}): void {
    const cos = Math.cos(facing);
    // 真上や真下を狙っている時に、左右へばたつかせない
    if (cos * this.side < -0.1) this.side = this.side === 1 ? -1 : 1;
    this.poseBody();
    this.poseArm(facing, back, swing);
    for (const p of this.parts) p.setAlpha(this.host.alpha);
  }

  /** 部品の並びを崩さずに、全体を1枚の絵のように転がす動きを作る。返り値へ、動いた距離・角度・大きさ・濃さを渡す */
  freeze(): (dx: number, dy: number, angle: number, scale: number, alpha: number) => void {
    const { x, y } = this.host;
    const start = this.parts.map((p) => ({ x: p.x - x, y: p.y - y, rotation: p.rotation, scale: p.scale }));
    return (dx, dy, angle, scale, alpha) => {
      const c = Math.cos(angle) * scale;
      const s = Math.sin(angle) * scale;
      this.parts.forEach((p, i) => {
        const o = start[i];
        p.setPosition(x + dx + o.x * c - o.y * s, y + dy + o.x * s + o.y * c);
        p.setRotation(o.rotation + angle).setScale(o.scale * scale).setAlpha(alpha);
      });
      this.host.setPosition(x + dx, y + dy).setAlpha(alpha);
    };
  }

  private poseBody(): void {
    const { host, side, spec, moving, lean, timeMs } = this;
    const { scale } = host;
    // 片足で踏んでいる間に沈み、両足が浮く間に上がる。止まっている間は息をする
    const bob = GAIT.bob * this.stride * Math.cos((this.phase - GAIT.stance / 2) * Math.PI * 4);
    const breath = GAIT.breath * Math.sin((timeMs / GAIT.breathMs) * Math.PI * 2);
    const lift = lerp(breath, bob, moving);
    // 右向きの座標(x が前)で組み立ててから、画面に置く
    const put = (p: Part, x: number, y: number, rotation: number) =>
      p.setPosition(host.x + x * side * scale, host.y + y * scale).setRotation(rotation * side).setFlipX(side < 0).setScale(scale);
    const tilt = lean * side;
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    const attach = (o: Point): Point => ({ x: o.x * c - o.y * s, y: o.x * s + o.y * c + lift });

    put(this.torso, 0, lift, tilt);
    if (this.scarf) {
      const at = attach(RIGS.player.scarf);
      const flutter = Math.sin((timeMs / GAIT.flutterMs) * Math.PI * 2) * DegToRad(lerp(GAIT.flutterIdle, GAIT.flutterRun, moving));
      put(this.scarf, at.x, at.y, this.scarfAngle + flutter);
    }

    const hip = attach(spec.hip);
    const ground = spec.hip.y + GAIT.hipHeight;
    const step = (leg: Leg, phase: number, restX: number) => {
      const foot = this.foot(phase);
      const fx = spec.hip.x + lerp(restX, foot.x, moving);
      // つま先立ちになる分だけ足首を上げ、つま先が地面にめり込まないようにする
      const fy = ground - (foot.lift + Math.max(0, Math.sin(foot.angle)) * GAIT.toeLength) * moving;
      const knee = bendKnee(fx - hip.x, fy - hip.y, spec.thigh, spec.shin);
      const kx = hip.x + Math.sin(knee.thigh) * spec.thigh;
      const ky = hip.y + Math.cos(knee.thigh) * spec.thigh;
      put(leg.thigh, hip.x, hip.y, -knee.thigh);
      put(leg.shin, kx, ky, -knee.shin);
      put(leg.boot, kx + Math.sin(knee.shin) * spec.shin, ky + Math.cos(knee.shin) * spec.shin, foot.angle * moving);
    };
    step(this.near, this.phase, GAIT.restFront);
    step(this.far, (this.phase + 0.5) % 1, GAIT.restBack);
  }

  /** 1周期の中での足の位置。前半は地面を踏んで後ろへ流れ、後半は持ち上げて前へ戻す */
  private foot(phase: number): { x: number; lift: number; angle: number } {
    const { stance } = GAIT;
    const reach = GAIT.reach * this.stride;
    if (phase < stance) {
      const t = phase / stance;
      // 蹴る直前に、かかとが上がる
      return { x: lerp(reach, -reach, t), lift: 0, angle: DegToRad(GAIT.heelUp) * this.stride * Math.max(0, t - 0.6) * 2.5 };
    }
    const t = (phase - stance) / (1 - stance);
    const smooth = t * t * (3 - 2 * t);
    // 持ち上げるのは早め。つま先は下向きから、着地の前に少し上を向く
    const lift = GAIT.lift * this.stride * Math.sin(Math.PI * Math.pow(t, 0.8));
    return { x: lerp(-reach, reach, smooth), lift, angle: DegToRad(lerp(GAIT.heelUp, -GAIT.toeUp, smooth)) * this.stride * (1 - Math.max(0, t - 0.8) * 5) };
  }

  private poseArm(facing: number, back: number, swing: number): void {
    const { host, side, spec, muzzle } = this;
    const { scale } = host;
    const left = side < 0;
    const sway = DegToRad(spec.armSway) * this.stride * this.moving * Math.sin(this.phase * Math.PI * 2);
    const angle = this.solve(facing).angle + (swing + sway) * side;
    const x = host.x + spec.shoulder.x * side * scale - Math.cos(facing) * back;
    const y = host.y + spec.shoulder.y * scale - Math.sin(facing) * back;
    this.arm.setPosition(x, y).setRotation(angle).setFlipY(left).setScale(scale);
    if (!this.gun) return;
    const my = muzzle.y * side;
    this.gun
      .setPosition(x + Math.cos(angle) * muzzle.x - Math.sin(angle) * my, y + Math.sin(angle) * muzzle.x + Math.cos(angle) * my)
      .setRotation(angle)
      .setFlipY(left);
  }

  /** 銃口が狙いの線に乗る腕の角度と、その時の中心から銃口までの距離 */
  private solve(facing: number): { angle: number; reach: number } {
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    const sx = this.spec.shoulder.x * this.side;
    const sy = this.spec.shoulder.y;
    const length = Math.hypot(this.muzzle.x, this.muzzle.y);
    const off = Math.asin((cos * sy - sin * sx) / length);
    return {
      angle: facing - off - Math.atan2(this.muzzle.y * this.side, this.muzzle.x),
      reach: cos * sx + sin * sy + Math.cos(off) * length,
    };
  }
}

/** 銃を from から to へなめらかに回す。近い側から回る */
export function turnToward(from: number, to: number, dtMs: number): number {
  return Phaser.Math.Angle.Wrap(from + Phaser.Math.Angle.Wrap(to - from) * (1 - Math.exp(-dtMs / GAIT.turnMs)));
}

/** 腰から見た足首の位置(x が前、y が下)に届く、太ももとすねの角度。真下が 0、前が正。膝は前へ曲げる */
function bendKnee(x: number, y: number, thigh: number, shin: number): { thigh: number; shin: number } {
  // 伸び切ると膝が鳴ったように震えるので、少し手前で止める
  const d = Math.min(Math.hypot(x, y), (thigh + shin) * 0.995);
  const bend = Math.acos(Phaser.Math.Clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
  const base = Math.atan2(x, y);
  const a = base + bend;
  return { thigh: a, shin: Math.atan2(Math.sin(base) * d - Math.sin(a) * thigh, Math.cos(base) * d - Math.cos(a) * thigh) };
}
