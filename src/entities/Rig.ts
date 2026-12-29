import Phaser from 'phaser';
import { FEEL, GAIT, HIT, RIGS, type RigKind } from '../config/balance';
import type { HitShape, HitZone } from '../logic/HitShapes';
import { rigTex, TEX } from '../world/Textures';

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Pose {
  /** 反動で銃が後ろへ下がる長さ */
  kick?: number;
  /** 狙いからさらに腕を回す角度(ラジアン)。正で振り下ろす */
  swing?: number;
}

type Part = Phaser.GameObjects.Image;

interface Leg {
  readonly boot: Part;
  readonly thigh: Part;
  readonly shin: Part;
}

/** 部位を [始点 x, y, 終点 x, y, 太さ] で表したもの */
type Bone = readonly [number, number, number, number, number];

/** 奥の脚は暗くして、手前の脚と見分けられるようにする */
const FAR_TINT = 0x969696;

const { Linear: lerp, DegToRad } = Phaser.Math;

/**
 * 横から見たキャラの絵を、部品ごとに動かして組み立てる。
 * - 腕と銃は肩で回し、銃身を狙う方向へまっすぐ向ける。弾と照準線は、銃身を延ばした線(bore)の上を通す。
 *   体が揺れても腕は揺らさない
 * - 上半身は、狙う高さに合わせて腰から反らし、かがめる。肩も一緒に動く
 * - 脚は、足の置き場所を先に決めて、膝の曲がりを逆算する
 * - 頭は首で回し、狙う高さへ顔を向ける
 * - 弾の当たり判定(hitShapes)も、絵を置くのと同じ計算で動かす
 * 物理の体を持つスプライト(host)には足元の影だけを描き、部品はその位置・大きさ・濃さに合わせる。
 */
export class Rig {
  /** 影を除くすべての絵。奥から手前の順 */
  readonly parts: Part[];
  /** 弾が当たる部位。pose のたびに、絵と同じ場所へ動く */
  readonly hitShapes: HitShape[] = [];
  /** 体の中心から、いちばん遠い部位の端までの距離 */
  hitReach = 0;

  private readonly spec: (typeof RIGS)[RigKind];
  private readonly far: Leg;
  private readonly near: Leg;
  private readonly torso: Part;
  private readonly head: Part;
  private readonly arm: Part;
  private readonly gun?: Part;
  private readonly scarf?: Part;
  private readonly muzzle: Point;
  /** 銃口の代わりに壁を避ける、武器の先(棍棒)。肩から見た位置 */
  private readonly tip?: Point;

  /** 右向きなら 1、左向きなら -1 */
  private side: 1 | -1 = 1;
  /** 走りの1周期の中の位置(0〜1) */
  private phase = Math.random();
  /** 構え(0)から走り(1)への移り具合 */
  private moving = 0;
  /** 歩幅の割合。遅いほど小さい */
  private stride = 0;
  private lean = 0;
  /** 狙う高さに合わせた上半身の曲げ具合。真上で -1、真下で 1 */
  private bend = 0;
  private bendGoal = 0;
  private scarfAngle = 0;
  private timeMs = Math.random() * 1000;
  /** 壁に入らないよう、腕と銃をそらしている角度 */
  private dodge = 0;
  /** hitShapes のうち、次に位置を決めるもの */
  private nextShape = 0;

  constructor(
    layer: Phaser.GameObjects.Layer,
    private readonly host: Phaser.GameObjects.Sprite,
    kind: RigKind,
    /** 腕と別の絵になっている銃 */
    gun?: { texture: string; length: number },
  ) {
    this.spec = RIGS[kind];
    this.muzzle = gun ? { x: gun.length, y: this.spec.muzzle.y } : this.spec.muzzle;
    if (kind === 'rusher') {
      const { tip, shoulder } = RIGS.rusher;
      this.tip = { x: tip.x - shoulder.x, y: tip.y - shoulder.y };
    }
    const tex = rigTex(kind);
    const add = (key: string): Part => host.scene.add.image(host.x, host.y, key);
    const leg = (): Leg => ({ boot: add(tex.boot), thigh: add(tex.thigh), shin: add(tex.shin) });
    this.far = leg();
    this.near = leg();
    if (kind === 'player') this.scarf = add(TEX.playerScarf);
    this.torso = add(tex.torso);
    this.head = add(tex.head);
    if (gun) this.gun = add(gun.texture).setOrigin(1, 0.5);
    this.arm = add(tex.arm);

    const { far, near } = this;
    const order = [far.boot, far.thigh, far.shin, near.boot, near.thigh, near.shin, this.scarf, this.torso, this.head, this.gun, this.arm];
    this.parts = order.filter((p) => p !== undefined);
    layer.add(this.parts);
    this.clearTint();
  }

  /** 銃身を延ばした線。x, y は線の上で体の中心にいちばん近い点(弾の出発点)、reach はそこから銃口までの距離 */
  bore(facing: number): { x: number; y: number; reach: number } {
    const side = this.sideFor(facing);
    const m = this.onArm(this.muzzle, facing, side);
    const off = this.boreOffset(facing, side);
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    return { x: this.host.x - sin * off, y: this.host.y + cos * off, reach: m.x * cos + m.y * sin };
  }

  /** 体の中心から見て angle の向き、distance 先にある点を、銃身の線が通るようにする狙いの向き */
  aimAt(angle: number, distance: number): number {
    const solve = (side: number) => {
      let facing = angle;
      for (let i = 0; i < 3; i++) facing = angle - Math.asin(Phaser.Math.Clamp(this.boreOffset(facing, side) / distance, -1, 1));
      return facing;
    };
    const side = this.sideFor(angle);
    const facing = solve(side);
    return this.sideFor(facing) === side ? facing : solve(-side);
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
    this.bend = lerp(this.bend, this.bendGoal, 1 - Math.exp(-dtMs / GAIT.bendMs));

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
  pose(facing: number, { kick = 0, swing = 0 }: Pose = {}): void {
    this.nextShape = 0;
    this.hitReach = 0;
    this.side = this.sideFor(facing);
    this.bendGoal = Math.sin(facing);
    this.poseBody(facing);
    this.poseArm(facing + this.dodge, kick, swing);
    for (const p of this.parts) p.setAlpha(this.host.alpha);
  }

  /**
   * 腕と銃が壁に入らないよう、肩を軸に、壁に沿う向きへそらす。後ろへ引くと肩が胴から外れて見えるので、引かない。
   * room は、体の中心からその向きへ、壁までの距離
   */
  avoidWalls(facing: number, dtMs: number, room: (angle: number) => number): void {
    const side = this.sideFor(facing);
    const fits = (deg: number) => {
      const end = this.onArm(this.tip ?? this.muzzle, facing + DegToRad(deg), side);
      return room(Math.atan2(end.y, end.x)) >= Math.hypot(end.x, end.y);
    };
    let target = 0;
    if (!fits(0)) {
      // 体の前側へそらす。真横を向いている時は下げる。すでにそらしていれば同じ側を保ち、左右へ迷って震えるのを防ぐ
      const front = Math.sin(facing) > 0.5 ? -side : side;
      const first = this.dodge === 0 ? front : Math.sign(this.dodge);
      for (let deg = 5; deg <= FEEL.gunTurnMax && target === 0; deg += 5) {
        const other = deg - FEEL.gunTurnBias;
        if (fits(first * deg)) target = first * DegToRad(deg);
        else if (other > 0 && fits(-first * other)) target = -first * DegToRad(other);
      }
    }
    this.dodge = lerp(this.dodge, target, 1 - Math.exp((-FEEL.gunTurnSpeed * dtMs) / 1000));
    if (target === 0 && Math.abs(this.dodge) < 0.01) this.dodge = 0;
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

  private poseBody(facing: number): void {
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
    const attach = (o: Point): Point => {
      const { x, y } = this.onTorso(o);
      return { x: x * c - y * s, y: x * s + y * c + lift };
    };

    // 右向きの座標で、at を基点に angle だけ回した部位を、当たり判定に置く
    const hit = (zone: HitZone, at: Point, angle: number, [x0, y0, x1, y1, r]: Bone) => {
      const hc = Math.cos(angle);
      const hs = Math.sin(angle);
      this.placeShape(
        zone,
        host.x + (at.x + x0 * hc - y0 * hs) * side * scale,
        host.y + (at.y + x0 * hs + y0 * hc) * scale,
        host.x + (at.x + x1 * hc - y1 * hs) * side * scale,
        host.y + (at.y + x1 * hs + y1 * hc) * scale,
        r,
      );
    };

    const back = tilt + this.bendAngle;
    const middle = attach({ x: 0, y: 0 });
    put(this.torso, middle.x, middle.y, back);
    for (const b of spec.hit.torso) hit('body', middle, back, b);

    // 狙いが上なら顔も上へ、下なら下へ
    const pitch = Math.atan2(Math.sin(facing), Math.max(0, Math.cos(facing) * side)) * GAIT.headFollow;
    const nod = back + Phaser.Math.Clamp(pitch - this.bendAngle, -DegToRad(GAIT.headUp), DegToRad(GAIT.headDown));
    const neck = attach(spec.neck);
    put(this.head, neck.x, neck.y, nod);
    for (const { x, y, r } of spec.hit.head) hit('head', neck, nod, [x, y, x, y, r]);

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
      const ankle = { x: kx + Math.sin(knee.shin) * spec.shin, y: ky + Math.cos(knee.shin) * spec.shin };
      put(leg.boot, ankle.x, ankle.y, foot.angle * moving);
      hit('limb', hip, 0, [0, 0, kx - hip.x, ky - hip.y, HIT.thighRadius]);
      hit('limb', ankle, 0, [kx - ankle.x, ky - ankle.y, 0, 0, HIT.shinRadius]);
      hit('limb', ankle, foot.angle * moving, [-HIT.heel, HIT.sole, HIT.toe, HIT.sole, HIT.bootRadius]);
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

  private placeShape(zone: HitZone, x0: number, y0: number, x1: number, y1: number, radius: number): void {
    const r = radius * this.host.scale;
    const s = (this.hitShapes[this.nextShape++] ??= { zone, r, x0, y0, x1, y1 });
    Object.assign(s, { zone, r, x0, y0, x1, y1 });
    const { x, y } = this.host;
    this.hitReach = Math.max(this.hitReach, Math.hypot(x0 - x, y0 - y) + r, Math.hypot(x1 - x, y1 - y) + r);
  }

  private poseArm(facing: number, kick: number, swing: number): void {
    const { host, side, spec, muzzle } = this;
    const { scale } = host;
    const left = side < 0;
    // 壁を避けている間は、腕を振ると壁に入るので止める
    const free = Math.max(0, 1 - Math.abs(this.dodge) * 4);
    const sway = free * DegToRad(spec.armSway) * this.stride * this.moving * Math.sin(this.phase * Math.PI * 2);
    const angle = this.armAngle(facing, side) + (swing + sway) * side;
    // 腕は肩から外れて見えない分だけ下げ、残りの反動は銃だけを滑らせる
    const give = Math.min(kick, GAIT.shoulderGive);
    const shoulder = this.shoulder;
    const x = host.x + shoulder.x * side * scale - Math.cos(facing) * give;
    const y = host.y + shoulder.y * scale - Math.sin(facing) * give;
    this.arm.setPosition(x, y).setRotation(angle).setFlipY(left).setScale(scale);
    const c = Math.cos(angle) * scale;
    const s = Math.sin(angle) * scale;
    for (const [x0, y0, x1, y1, r] of spec.hit.arm) {
      this.placeShape('limb', x + x0 * c - y0 * side * s, y + x0 * s + y0 * side * c, x + x1 * c - y1 * side * s, y + x1 * s + y1 * side * c, r);
    }
    if (!this.gun) return;
    const my = muzzle.y * side;
    const mx = muzzle.x - (kick - give);
    this.gun
      .setPosition(x + Math.cos(angle) * mx - Math.sin(angle) * my, y + Math.sin(angle) * mx + Math.cos(angle) * my)
      .setRotation(angle)
      .setFlipY(left);
  }

  /** facing を狙う時の体の向き。真上や真下を狙っている時に、左右へばたつかせない */
  private sideFor(facing: number): 1 | -1 {
    if (Math.cos(facing) * this.side >= -0.1) return this.side;
    return this.side === 1 ? -1 : 1;
  }

  /** 銃身が facing を向く時の腕の角度 */
  private armAngle(facing: number, side: number): number {
    return facing - DegToRad(this.spec.boreTilt) * side;
  }

  /** 体の中心から見た、腕の絵の上の点 p(肩が原点)の位置 */
  private onArm(p: Point, facing: number, side: number): Point {
    const angle = this.armAngle(facing, side);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const y = p.y * side;
    const shoulder = this.shoulder;
    return { x: shoulder.x * side + p.x * c - y * s, y: shoulder.y + p.x * s + y * c };
  }

  /** 右向きの座標での、肩の位置 */
  private get shoulder(): Point {
    const { x, y } = this.onTorso(this.spec.shoulder);
    return { x: x + Math.max(0, -this.bend) * GAIT.armForward, y };
  }

  /** 上半身を曲げている角度(ラジアン)。前へかがむ向きが正 */
  private get bendAngle(): number {
    return this.bend * DegToRad(this.bend < 0 ? GAIT.bendUp : GAIT.bendDown);
  }

  /** 右向きの座標で、胴の上の点 o が、狙う高さに合わせて腰から曲げた時に来る位置 */
  private onTorso(o: Point): Point {
    const { hip } = this.spec;
    const { bend, bendAngle } = this;
    const c = Math.cos(bendAngle);
    const s = Math.sin(bendAngle);
    const dx = o.x - hip.x;
    const dy = o.y - hip.y;
    return {
      x: hip.x + dx * c - dy * s - bend * (bend < 0 ? GAIT.hipForward : GAIT.hipBack),
      y: hip.y + dx * s + dy * c + Math.abs(bend) * GAIT.crouch,
    };
  }

  /** 銃身の線が、体の中心からどれだけ横にずれているか(進む向きの右が正) */
  private boreOffset(facing: number, side: number): number {
    const m = this.onArm(this.muzzle, facing, side);
    return m.y * Math.cos(facing) - m.x * Math.sin(facing);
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
