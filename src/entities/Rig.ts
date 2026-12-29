import Phaser from 'phaser';
import sheet from '../assets/chars/sheet.json';
import { AIM_POSE, FEEL, GAIT, HIT, RIG, type RigKind, type WeaponId } from '../config/balance';
import type { HitShape, HitZone } from '../logic/HitShapes';
import { groundedSpan } from '../world/cover';
import type { MapData } from '../world/MapData';
import { aimTex, CHAR_PARTS, charTex, gunTex, plainTex, STEPS_TEX } from '../world/Textures';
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

/** 体の寸法。どの並びも、銃の構え(0 下ろした、1 持ち上げる途中、2 照準器をのぞく)の順。鬼は 0 だけ */
interface Spec {
  readonly muzzles: Spot[];
  /** [右腕, 左腕] の [肩, ひじ, 手] */
  readonly arms: Spot[][][];
  /** 構えた時に、頭と胸が動く長さ */
  readonly heads?: Spot[];
  readonly chests?: Spot[];
  /** 棍棒の先 */
  readonly tip?: Spot;
}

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
 * - 狙っている間は、銃を持ち上げて照準器をのぞく構え(aim)の絵に替える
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

  private readonly spec: Spec;
  /** 構えごとの、銃身の先。のぞく構えの絵が無ければ、下ろした構えだけになる */
  private readonly muzzles: Spot[];
  /** 0 が銃を下ろした構え、1 がのぞく構え */
  private raise = 0;
  /** 構えたままでいる残り時間 */
  private holdMs = 0;
  /** 今の絵の構え(Spec の並びの番号) */
  private stance = 0;
  private readonly body: Part;
  /** 絵を読み込めず、図形で表示しているなら無い */
  private readonly legs?: Part;
  /** 脚が2マスにまたがり、壁に隠れる高さが左右で違う時に、右のマスの分を描く */
  private readonly legsRight?: Part;
  /** 床に落ちる影。上半身と銃の分と、脚の分 */
  private readonly shadow?: Part;
  private readonly steps?: Part;
  private readonly scarf?: Part;
  private readonly gun?: Part;
  /** 撃たれた時に、脚と体に重ねる白い膜。parts の先頭から順に重ねる */
  private readonly veils: Part[] = [];
  private flashing = false;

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
    private readonly kind: RigKind,
    /** 体と別の絵になっている銃 */
    private readonly weapon?: WeaponId,
  ) {
    const { textures } = host.scene;
    this.spec = sheet.kinds[kind];
    const canAim = [aimTex(charTex(kind)), ...(weapon ? [aimTex(gunTex(weapon))] : [])].every((key) => textures.exists(key));
    const longer = weapon ? sheet.guns[weapon] - this.spec.muzzles[0][0] : 0;
    this.muzzles = this.spec.muzzles.slice(0, canAim ? undefined : 1).map(([f, r, u]) => [f + longer, r, u]);

    const add = (key: string): Part => {
      const p = host.scene.add.image(host.x, host.y, key);
      layer.add(p);
      return p;
    };
    const tex = charTex(kind);
    if (!textures.exists(tex) || !textures.exists(STEPS_TEX) || (weapon && !textures.exists(gunTex(weapon)))) {
      this.body = add(plainTex(kind));
      this.parts = [this.body];
      return;
    }
    host.setVisible(false);
    this.shadow = shadows.add(tex);
    this.steps = shadows.add(STEPS_TEX);
    this.legs = add(tex);
    this.legsRight = add(tex).setVisible(false);
    this.body = add(tex);
    if (kind === 'player') this.scarf = add(tex);
    if (weapon) this.gun = add(gunTex(weapon));
    this.veils = [add(tex), add(tex), add(tex)];
    for (const p of this.veils) p.setTintFill(0xffffff).setVisible(false);
    this.parts = [this.legs, this.legsRight, this.body, this.scarf, this.gun].filter((p) => p !== undefined);
  }

  /** 銃身を延ばした線。撃つのは狙っている時だけなので、のぞく構えで決める。x, y は線の上で体の中心にいちばん近い点(弾の出発点)、reach はそこから銃口までの距離 */
  bore(facing: number): { x: number; y: number; reach: number } {
    const m = project(this.muzzles[this.muzzles.length - 1], yawOf(facing));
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
    this.flashing = on;
    this.veils.forEach((p, i) => p.setVisible(on && this.parts[i].visible));
  }

  /** 狙っている間は銃を持ち上げて照準器をのぞき、狙うのをやめて少したったら下ろす */
  aim(on: boolean, dtMs: number): void {
    if (this.muzzles.length === 1) return;
    this.holdMs = on ? AIM_POSE.holdMs : this.holdMs - dtMs;
    this.raise = Phaser.Math.Clamp(this.raise + (this.holdMs > 0 ? dtMs / AIM_POSE.raiseMs : -dtMs / AIM_POSE.lowerMs), 0, 1);
    this.stance = this.raise === 0 ? 0 : this.raise < 0.5 ? 1 : 2;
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

  /** host の今の位置・大きさ・濃さに、すべての部品を合わせる。壁の向こうにある脚は隠す */
  pose(map: MapData, facing: number, { kick = 0, windup = 0, strike = 0 }: Pose = {}): void {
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
    this.poseLegs(map, step);
    this.placeHits(aim, lift, step);
    for (const p of this.parts) p.setAlpha(this.host.alpha);
    this.shadow?.setAlpha(this.host.alpha);
    this.steps?.setAlpha(this.host.alpha);
    this.veils.forEach((veil, i) => {
      const p = this.parts[i];
      // 右の脚は、撃たれている間にも現れたり消えたりする
      veil.setVisible(this.flashing && p.visible);
      if (!veil.visible) return;
      veil.setTexture(p.texture.key, p.frame.name).setPosition(p.x, p.y).setRotation(p.rotation).setScale(p.scaleX).setAlpha(FEEL.hitFlashAlpha * p.alpha);
      copyCrop(p, veil);
    });
  }

  /**
   * 銃や棍棒が壁に入らないよう、上半身ごと、壁に沿う向きへそらす。
   * room は、体の中心からその向きへ、壁までの距離
   */
  avoidWalls(facing: number, dtMs: number, room: (angle: number) => number): void {
    const { DegToRad } = Phaser.Math;
    const fits = (deg: number) => {
      const end = project(this.spec.tip ?? this.muzzles[this.stance], yawOf(facing + DegToRad(deg)));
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
  private put(p: Part, tex: string, frame: string, density: number, x: number, y: number, rotation = 0): void {
    const { host } = this;
    if (p.frame.name !== frame || p.texture.key !== tex) p.setTexture(tex, frame);
    p.setPosition(host.x + x * host.scale, host.y + y * host.scale).setRotation(rotation).setScale(host.scale / density);
  }

  private poseUpper(aim: number, lift: number, kick: number, windup: number, strike: number): void {
    const { host } = this;
    if (!this.legs) {
      this.body.setPosition(host.x, host.y).setRotation(aim).setScale(host.scale);
      return;
    }
    // 構えた絵は、別の画像に入っている
    const { stance } = this;
    const inStance = (key: string) => (stance ? aimTex(key) : key);
    const tex = inStance(charTex(this.kind));
    const suffix = stance || '';
    const muzzle = this.muzzles[stance];
    const body = `body${this.spec.tip ? clubPose(windup, strike) : stance}`;
    const { index, rest } = nearest(aim, this.countOf(tex, body));
    // 選んだ絵を残りの角度だけ回した時に、銃口が、狙う方向から計算した位置へ来るようにずらす
    const pivot = project([0, 0, RIG.bodyPivot], 0);
    const from = project(muzzle, yawOf(aim - rest));
    const to = project(muzzle, yawOf(aim));
    const c = Math.cos(rest);
    const s = Math.sin(rest);
    const x = to.x - ((from.x - pivot.x) * c - (from.y - pivot.y) * s);
    const y = to.y - ((from.x - pivot.x) * s + (from.y - pivot.y) * c);
    // 体は少しだけ押され、銃はその分も合わせて後ろへ滑る
    const give = Math.min(kick, GAIT.shoulderGive);
    const back = (by: number): [number, number] => [x - Math.cos(aim) * by, y - Math.sin(aim) * by - lift];
    this.put(this.body, tex, `${body}_${index}`, CHAR_PARTS.density, ...back(give), rest);
    if (this.gun && this.weapon) this.put(this.gun, inStance(gunTex(this.weapon)), `gun${suffix}_${index}`, CHAR_PARTS.density, ...back(kick), rest);

    if (this.scarf) {
      const near = nearest(aim, this.countOf(tex, `scarf${suffix}0`));
      const beat = this.legsGoal === null ? GAIT.flutterIdleMs : GAIT.flutterRunMs;
      const flap = Math.floor(this.timeMs / beat) % CHAR_PARTS.scarfFrames;
      const neck = project([0, 0, RIG.scarfPivot], 0);
      this.put(this.scarf, tex, `scarf${suffix}${flap}_${near.index}`, CHAR_PARTS.density, neck.x, neck.y - lift, near.rest);
    }
    if (this.shadow) {
      const near = nearest(aim, this.countOf(tex, `shadow${suffix}`));
      // 体が上下した分だけ、影は光の向きに伸び縮みする
      const rise = lift / RISE;
      this.put(this.shadow, tex, `shadow${suffix}_${near.index}`, sheet.density.shadow, RIG.shadow.x + rise * RIG.sun.x, RIG.feet + (RIG.shadow.y + rise * RIG.sun.y) * FLAT);
    }
  }

  private poseLegs(map: MapData, step: number): void {
    if (!this.legs || !this.legsRight || !this.steps) return;
    const tex = charTex(this.kind);
    const frame = String(step).padStart(2, '0');
    const part = `legs${frame}`;
    const { index } = nearest(this.legsFacing ?? 0, this.countOf(tex, part));
    const at = project([0, 0, RIG.legsPivot], 0);
    this.put(this.legs, tex, `${part}_${index}`, sheet.density.legs, at.x, at.y);
    this.coverLegs(map, this.legs, this.legsRight);
    this.put(this.steps, STEPS_TEX, `steps${frame}_${index}`, sheet.density.steps, RIG.shadow.x, RIG.feet + RIG.shadow.y * FLAT);
  }

  /** 壁の向こう側に立っている時は、壁に隠れる分だけ脚を切り取る */
  private coverLegs(map: MapData, legs: Part, right: Part): void {
    // 倒れて消えた後は、何も出さない
    if (!legs.visible) return;
    const { host } = this;
    const x0 = legs.x - legs.displayOriginX * legs.scaleX;
    const y0 = legs.y - legs.displayOriginY * legs.scaleY;
    const [x1, y1] = [x0 + legs.displayWidth, y0 + legs.displayHeight];
    const foot = host.y + RIG.feet;
    // 脚の絵は1マスより狭いので、またがっても2マスまで
    const seam = Phaser.Math.Clamp((Math.floor(x0 / map.tileSize) + 1) * map.tileSize, x0, x1);
    const a = groundedSpan(map, x0, y0, y1, foot);
    const b = seam < x1 ? groundedSpan(map, seam, y0, y1, foot) : a;
    const cut = (p: Part, from: number, to: number, [top, bottom]: readonly [number, number]) =>
      p.setCrop((from - x0) / p.scaleX, (top - y0) / p.scaleY, (to - from) / p.scaleX, (bottom - top) / p.scaleY);
    const split = a[0] !== b[0] || a[1] !== b[1];
    right.setVisible(split);
    if (split) {
      right.setTexture(legs.texture.key, legs.frame.name).setPosition(legs.x, legs.y).setScale(legs.scaleX);
      cut(right, seam, x1, b);
      cut(legs, x0, seam, a);
    } else if (a[0] > y0 || a[1] < y1) {
      cut(legs, x0, x1, a);
    } else if (legs.isCropped) {
      legs.setCrop();
    }
  }

  /** その部品の絵が何方向あるか */
  private countOf(tex: string, part: string): number {
    return (this.host.scene.textures.get(tex).customData as Record<string, number>)[part];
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
    const { stance } = this;
    const { arms, heads, chests } = this.spec;
    const at = moved(head.at, heads?.[stance]);
    line('head', at, at, head.radius, lift, yaw);
    line('body', torso.from, moved(torso.to, chests?.[stance]), torso.radius, lift, yaw);
    for (const [shoulder, elbow, hand] of arms[stance]) {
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
    const m = project(this.muzzles[this.muzzles.length - 1], yawOf(facing));
    return m.y * Math.cos(facing) - m.x * Math.sin(facing);
  }
}

const moved = (p: Spot, by: Spot = [0, 0, 0]): Spot => p.map((v, i) => v + by[i]);

/** 切り取る範囲を、同じ絵を重ねる膜にもそろえる */
function copyCrop(from: Part, to: Part): void {
  if (!from.isCropped) {
    if (to.isCropped) to.setCrop();
    return;
  }
  const { x, y, width, height } = (from as unknown as { _crop: Phaser.Geom.Rectangle })._crop;
  to.setCrop(x, y, width, height);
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
