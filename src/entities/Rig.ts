import Phaser from 'phaser';
import sheet from '../assets/chars/sheet.json';
import { FEEL, GAIT, HIT, RIG, type RigKind, type WeaponId } from '../config/balance';
import type { HitShape, HitZone } from '../logic/HitShapes';
import { CHAR_PARTS, charTex, gunTex, plainTex, STEPS_TEX } from '../world/Textures';
import type { Shadows } from './Shadows';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** 体から見た位置。(前, 右, 上)の px で、足元の中央が原点 */
type Spot = readonly number[];

export interface Pose {
  /** 反動で銃が後ろへ下がる長さ */
  kick?: number;
  /** 棍棒を振りかぶった具合と、振り下ろした直後の具合(0〜1) */
  windup?: number;
  strike?: number;
}

type Part = Phaser.GameObjects.Image;

/** 片脚の [腰, 膝, 足首, つま先の角度] */
type LegJoints = readonly [Spot, Spot, Spot, number];

const TURN = Math.PI * 2;
const TILT = Phaser.Math.DegToRad(sheet.pitch);
/** 斜め上から見るので、奥行きと高さは、この割合に縮んで見える */
const FLAT = Math.sin(TILT);
const RISE = Math.cos(TILT);
const LEGS = sheet.legs as unknown as LegJoints[][];
const { Linear: lerp } = Phaser.Math;
const { Wrap: wrapAngle } = Phaser.Math.Angle;

/** 画面の上で facing の向きに見える、地面の上での向き */
const yawOf = (facing: number): number => Math.atan2(Math.sin(facing) / FLAT, Math.cos(facing));

/** 地面の上で yaw を向いた体の点 p が、画面のどこに見えるか。host の中心から見た位置 */
function project([f, r, u]: Spot, yaw: number): Point {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: f * c - r * s, y: RIG.feet + (f * s + r * c) * FLAT - u * RISE };
}

/** count 方向の絵のうち、facing にいちばん近いものの番号と、残りの角度 */
function nearest(facing: number, count: number): { index: number; rest: number } {
  const index = Phaser.Math.Wrap(Math.round((facing / TURN) * count), 0, count);
  return { index, rest: wrapAngle(facing - (index / count) * TURN) };
}

/**
 * 斜め上から見たキャラの絵を組み立てる。絵は tools/genchars.py が、立体の模型から全方向ぶん描き出したもの。
 * - 上半身と銃は、狙う方向にいちばん近い絵を選び、残りの角度だけ絵を回して、銃身を狙う方向へぴったり向ける。
 *   弾と照準線は、銃身を延ばした線(bore)の上を通す
 * - 脚は、進む方向と速さに合わせてコマを送る。上半身とは別の向きを向ける
 * - 弾の当たり判定(hitShapes)は、模型の関節の位置から、絵を置くのと同じ計算で動かす
 * 物理の体を持つスプライト(host)は表示せず、部品をその位置・大きさ・濃さに合わせる。
 */
export class Rig {
  /** 影を除くすべての絵。奥から手前の順 */
  readonly parts: Part[];
  /** 弾が当たる部位。pose のたびに、絵と同じ場所へ動く */
  readonly hitShapes: HitShape[] = [];
  /** 体の中心から、いちばん遠い部位の端までの距離 */
  hitReach = 0;

  private readonly spec: { arms: number[][][]; muzzle: number[]; tip?: number[] };
  /** 銃身の先 */
  private readonly muzzle: Spot;
  private readonly body: Part;
  /** 絵を読み込めず、図形で表示しているなら無い */
  private readonly legs?: Part;
  /** 床に落ちる影。上半身と銃の分と、脚の分 */
  private readonly shadow?: Part;
  private readonly steps?: Part;
  private readonly scarf?: Part;
  private readonly gun?: Part;
  /** 撃たれた時に、体と脚に重ねる白い膜 */
  private readonly veils: Part[] = [];

  private facing = 0;
  /** 走りの1周期の中の位置(0〜1) */
  private phase = Math.random();
  private pace = 0;
  private legsFacing: number | null = null;
  private legsGoal: number | null = null;
  private backward = false;
  private timeMs = Math.random() * 1000;
  /** 壁に入らないよう、上半身をそらしている角度 */
  private dodge = 0;
  /** hitShapes のうち、次に位置を決めるもの */
  private nextShape = 0;

  constructor(
    layer: Phaser.GameObjects.Layer,
    private readonly host: Phaser.GameObjects.Sprite,
    shadows: Shadows,
    kind: RigKind,
    /** 体と別の絵になっている銃 */
    gun?: WeaponId,
  ) {
    const { textures } = host.scene;
    this.spec = sheet.kinds[kind];
    const [, right, up] = this.spec.muzzle;
    this.muzzle = gun ? [sheet.guns[gun], right, up] : this.spec.muzzle;

    const add = (key: string): Part => {
      const p = host.scene.add.image(host.x, host.y, key);
      layer.add(p);
      return p;
    };
    const tex = charTex(kind);
    if (!textures.exists(tex) || !textures.exists(STEPS_TEX) || (gun && !textures.exists(gunTex(gun)))) {
      this.body = add(plainTex(kind));
      this.parts = [this.body];
      return;
    }
    host.setVisible(false);
    this.shadow = shadows.add(tex);
    this.steps = shadows.add(STEPS_TEX);
    this.legs = add(tex);
    this.body = add(tex);
    if (kind === 'player') this.scarf = add(tex);
    if (gun) this.gun = add(gunTex(gun));
    this.veils = [add(tex), add(tex)];
    for (const p of this.veils) p.setTintFill(0xffffff).setVisible(false);
    this.parts = [this.legs, this.body, this.scarf, this.gun].filter((p) => p !== undefined);
  }

  /** 銃身を延ばした線。x, y は線の上で体の中心にいちばん近い点(弾の出発点)、reach はそこから銃口までの距離 */
  bore(facing: number): { x: number; y: number; reach: number } {
    const m = project(this.muzzle, yawOf(facing));
    const off = this.boreOffset(facing);
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    return { x: this.host.x - sin * off, y: this.host.y + cos * off, reach: m.x * cos + m.y * sin };
  }

  /** 体の中心から見て angle の向き、distance 先にある点を、銃身の線が通るようにする狙いの向き */
  aimAt(angle: number, distance: number): number {
    let facing = angle;
    for (let i = 0; i < 4; i++) facing = angle - Math.asin(Phaser.Math.Clamp(this.boreOffset(facing) / distance, -1, 1));
    return facing;
  }

  setDepth(depth: number): void {
    this.host.setDepth(depth);
    this.parts.forEach((p, i) => p.setDepth(depth + (i + 1) * 1e-6));
    this.veils.forEach((p, i) => p.setDepth(depth + (this.parts.length + i + 1) * 1e-6));
  }

  /** 撃たれて白く光っているか。絵の質感が残る濃さで光らせる */
  setFlash(on: boolean): void {
    for (const p of this.veils) p.setVisible(on);
  }

  hide(): void {
    for (const p of [this.host, this.shadow, this.steps, ...this.parts, ...this.veils]) p?.setVisible(false);
  }

  destroy(): void {
    for (const p of [this.host, this.shadow, this.steps, ...this.parts, ...this.veils]) p?.destroy();
  }

  /** 進む速さと向きに合わせて、脚の動きを進める */
  walk(vx: number, vy: number, dtMs: number): void {
    // 縦の動きは縮んで見えているので、地面の上での速さに直す
    const speed = Math.hypot(vx, vy / FLAT);
    this.timeMs += dtMs;
    this.pace = speed;
    if (speed <= GAIT.minSpeed) {
      this.legsGoal = null;
      this.backward = false;
      return;
    }
    const heading = Math.atan2(vy, vx);
    // 向きと逆へ下がる時は、体の向きのまま逆回しで後ずさりに見せる
    const away = Math.abs(wrapAngle(heading - (this.facing + this.dodge)));
    this.backward = away > Phaser.Math.DegToRad(this.backward ? GAIT.backwardOff : GAIT.backwardOn);
    this.legsGoal = this.backward ? wrapAngle(heading + Math.PI) : heading;
    const cycle = speed < GAIT.runFrom ? GAIT.walkCycle : GAIT.runCycle;
    this.phase = Phaser.Math.Wrap(this.phase + ((this.backward ? -1 : 1) * speed * dtMs) / 1000 / cycle, 0, 1);
    this.turnLegs(this.legsGoal, dtMs);
  }

  /** host の今の位置・大きさ・濃さに、すべての部品を合わせる */
  pose(facing: number, { kick = 0, windup = 0, strike = 0 }: Pose = {}): void {
    this.nextShape = 0;
    this.hitReach = 0;
    this.facing = facing;
    const aim = facing + this.dodge;
    if (this.legsGoal === null) this.turnLegs(aim, this.host.scene.game.loop.delta);
    const step = this.legsGoal === null ? 0 : this.legFrame();
    // 走りで腰が上下する分と、止まっている時の息
    const bounce = LEGS[step][0][0][2] - LEGS[0][0][0][2];
    const breath = step === 0 ? GAIT.breath * Math.sin((this.timeMs / GAIT.breathMs) * TURN) : 0;
    const lift = (bounce + breath) * RISE;

    this.poseUpper(aim, lift, kick, windup, strike);
    this.poseLegs(step);
    this.placeHits(aim, lift, step);
    for (const p of this.parts) p.setAlpha(this.host.alpha);
    this.shadow?.setAlpha(this.host.alpha);
    this.steps?.setAlpha(this.host.alpha);
    [this.legs, this.body].forEach((p, i) => {
      const veil = this.veils[i];
      if (!p || !veil?.visible) return;
      veil.setFrame(p.frame.name).setPosition(p.x, p.y).setRotation(p.rotation).setScale(p.scaleX).setAlpha(FEEL.hitFlashAlpha * p.alpha);
    });
  }

  /**
   * 銃や棍棒が壁に入らないよう、上半身ごと、壁に沿う向きへそらす。
   * room は、体の中心からその向きへ、壁までの距離
   */
  avoidWalls(facing: number, dtMs: number, room: (angle: number) => number): void {
    const { DegToRad } = Phaser.Math;
    const fits = (deg: number) => {
      const end = project(this.spec.tip ?? this.muzzle, yawOf(facing + DegToRad(deg)));
      return room(Math.atan2(end.y, end.x)) >= Math.hypot(end.x, end.y);
    };
    let target = 0;
    if (!fits(0)) {
      // すでにそらしていれば同じ側を保ち、左右へ迷って震えるのを防ぐ
      const first = this.dodge < 0 ? -1 : 1;
      const bias = this.dodge === 0 ? 0 : FEEL.gunTurnBias;
      for (let deg = 5; deg <= FEEL.gunTurnMax && target === 0; deg += 5) {
        const other = deg - bias;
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
    const start = this.parts.map((p) => ({ x: p.x - x, y: p.y - y, rotation: p.rotation, scaleX: p.scaleX, scaleY: p.scaleY }));
    const under = [this.shadow, this.steps].filter((p) => p !== undefined).map((p) => ({ p, x: p.x - x, y: p.y - y }));
    return (dx, dy, angle, scale, alpha) => {
      const c = Math.cos(angle) * scale;
      const s = Math.sin(angle) * scale;
      this.parts.forEach((p, i) => {
        const o = start[i];
        p.setPosition(x + dx + o.x * c - o.y * s, y + dy + o.x * s + o.y * c);
        p.setRotation(o.rotation + angle).setScale(o.scaleX * scale, o.scaleY * scale).setAlpha(alpha);
      });
      for (const o of under) o.p.setPosition(x + dx + o.x, y + dy + o.y).setAlpha(alpha);
      this.host.setPosition(x + dx, y + dy).setAlpha(alpha);
    };
  }

  private turnLegs(goal: number, dtMs: number): void {
    this.legsFacing = this.legsFacing === null ? goal : turnToward(this.legsFacing, goal, dtMs, GAIT.legTurnMs);
  }

  /** 脚のコマの番号。0 が構え、次に歩き、走りと並ぶ */
  private legFrame(): number {
    if (this.pace < GAIT.runFrom) return 1 + Math.floor(this.phase * sheet.walk) % sheet.walk;
    return 1 + sheet.walk + Math.floor(this.phase * sheet.run) % sheet.run;
  }

  /** 絵を選び、host の中心から (x, y) の所へ置く */
  private put(p: Part, frame: string, density: number, x: number, y: number, rotation = 0): void {
    const { host } = this;
    if (p.frame.name !== frame) p.setFrame(frame);
    p.setPosition(host.x + x * host.scale, host.y + y * host.scale).setRotation(rotation).setScale(host.scale / density);
  }

  private poseUpper(aim: number, lift: number, kick: number, windup: number, strike: number): void {
    const { host } = this;
    if (!this.legs) {
      this.body.setPosition(host.x, host.y).setRotation(aim).setScale(host.scale);
      return;
    }
    const club = this.spec.tip ? clubPose(windup, strike) : 0;
    const count = this.countOf(this.body, `body${club}`);
    const { index, rest } = nearest(aim, count);
    // 選んだ絵を残りの角度だけ回した時に、銃口が、狙う方向から計算した位置へ来るようにずらす
    const pivot = project([0, 0, RIG.bodyPivot], 0);
    const from = project(this.muzzle, yawOf(aim - rest));
    const to = project(this.muzzle, yawOf(aim));
    const c = Math.cos(rest);
    const s = Math.sin(rest);
    const x = to.x - ((from.x - pivot.x) * c - (from.y - pivot.y) * s);
    const y = to.y - ((from.x - pivot.x) * s + (from.y - pivot.y) * c);
    // 体は少しだけ押され、銃はその分も合わせて後ろへ滑る
    const give = Math.min(kick, GAIT.shoulderGive);
    const back = (by: number): [number, number] => [x - Math.cos(aim) * by, y - Math.sin(aim) * by - lift];
    this.put(this.body, `body${club}_${index}`, CHAR_PARTS.density, ...back(give), rest);
    if (this.gun) this.put(this.gun, `gun_${index}`, CHAR_PARTS.density, ...back(kick), rest);

    if (this.scarf) {
      const near = nearest(aim, this.countOf(this.scarf, 'scarf0'));
      const beat = this.legsGoal === null ? GAIT.flutterIdleMs : GAIT.flutterRunMs;
      const flap = Math.floor(this.timeMs / beat) % CHAR_PARTS.scarfFrames;
      const neck = project([0, 0, RIG.scarfPivot], 0);
      this.put(this.scarf, `scarf${flap}_${near.index}`, CHAR_PARTS.density, neck.x, neck.y - lift, near.rest);
    }
    if (this.shadow) {
      const near = nearest(aim, this.countOf(this.shadow, 'shadow'));
      // 体が上下した分だけ、影は光の向きに伸び縮みする
      const rise = lift / RISE;
      this.put(this.shadow, `shadow_${near.index}`, sheet.density.shadow, RIG.shadow.x + rise * RIG.sun.x, RIG.feet + (RIG.shadow.y + rise * RIG.sun.y) * FLAT);
    }
  }

  private poseLegs(step: number): void {
    if (!this.legs || !this.steps) return;
    const frame = String(step).padStart(2, '0');
    const part = `legs${frame}`;
    const { index } = nearest(this.legsFacing ?? 0, this.countOf(this.legs, part));
    const at = project([0, 0, RIG.legsPivot], 0);
    this.put(this.legs, `${part}_${index}`, sheet.density.legs, at.x, at.y);
    this.put(this.steps, `steps${frame}_${index}`, sheet.density.steps, RIG.shadow.x, RIG.feet + RIG.shadow.y * FLAT);
  }

  /** その部品の絵が何方向あるか */
  private countOf(p: Part, part: string): number {
    return (p.texture.customData as Record<string, number>)[part];
  }

  private placeHits(aim: number, lift: number, step: number): void {
    const yaw = yawOf(aim);
    const { host } = this;
    const line = (zone: HitZone, a: Spot, b: Spot, r: number, up: number, at: number) => {
      const p = project(a, at);
      const q = project(b, at);
      this.placeShape(zone, host.x + p.x * host.scale, host.y + (p.y - up) * host.scale, host.x + q.x * host.scale, host.y + (q.y - up) * host.scale, r);
    };
    const { head, torso } = HIT;
    line('head', head.at, head.at, head.radius, lift, yaw);
    line('body', torso.from, torso.to, torso.radius, lift, yaw);
    for (const [shoulder, elbow, hand] of this.spec.arms) {
      line('limb', shoulder, elbow, HIT.armRadius, lift, yaw);
      line('limb', elbow, hand, HIT.armRadius, lift, yaw);
    }
    const legs = yawOf(this.legsFacing ?? aim);
    for (const [hip, knee, ankle] of LEGS[step]) {
      line('limb', hip, knee, HIT.thighRadius, 0, legs);
      line('limb', knee, ankle, HIT.shinRadius, 0, legs);
      const [f, r, u] = ankle;
      line('limb', [f - HIT.heel, r, u - HIT.sole], [f + HIT.toe, r, u - HIT.sole], HIT.bootRadius, 0, legs);
    }
  }

  private placeShape(zone: HitZone, x0: number, y0: number, x1: number, y1: number, radius: number): void {
    const r = radius * this.host.scale;
    const s = (this.hitShapes[this.nextShape++] ??= { zone, r, x0, y0, x1, y1 });
    Object.assign(s, { zone, r, x0, y0, x1, y1 });
    const { x, y } = this.host;
    this.hitReach = Math.max(this.hitReach, Math.hypot(x0 - x, y0 - y) + r, Math.hypot(x1 - x, y1 - y) + r);
  }

  /** 銃身の線が、体の中心からどれだけ横にずれているか(進む向きの右が正) */
  private boreOffset(facing: number): number {
    const m = project(this.muzzle, yawOf(facing));
    return m.y * Math.cos(facing) - m.x * Math.sin(facing);
  }
}

/** 棍棒の構えの番号。0 構え、1 振りかぶり、2 振り下ろす途中、3 振り切り */
function clubPose(windup: number, strike: number): number {
  const { swingStart, swingEnd, swingRest } = FEEL.club;
  if (strike > swingStart) return 2;
  if (strike > swingEnd) return 3;
  if (strike > swingRest) return 2;
  return windup > 0 ? 1 : 0;
}

/** 銃を from から to へなめらかに回す。近い側から回る */
export function turnToward(from: number, to: number, dtMs: number, easeMs: number = GAIT.turnMs): number {
  return wrapAngle(from + wrapAngle(to - from) * (1 - Math.exp(-dtMs / easeMs)));
}
