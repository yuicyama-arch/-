import { ENEMIES, ENEMY_AI, GRUNT, MARKSMAN, PLAYER, RUSHER, type EnemyDef, type EnemyKind } from '../config/balance';
import type { MapData } from '../world/MapData';
import type { Threat } from './Levels';
import type { NavGrid, Point } from './NavGrid';

export type EnemyState = 'patrol' | 'alert' | 'combat' | 'search';

/** 敵AIから見たプレイヤーの状況 */
export interface PlayerView extends Point {
  /** 茂みに隠れている、または倒れているなど、視認できない状態 */
  hidden: boolean;
  /** 移動の速さ(px/s)。動く先を読むのに使う */
  vx: number;
  vy: number;
}

/** 1フレーム分の行動。移動と発砲の実行は呼び出し側で行う */
export interface EnemyIntent {
  vx: number;
  vy: number;
  /**
   * このフレームで起きたこと。shoot は angle の方向へ発砲、swing は空振り、melee は命中。
   * aim は狙撃の予告開始(音の合図用)
   */
  action: 'none' | 'shoot' | 'swing' | 'melee' | 'aim';
  angle: number;
  /** shoot で狙った点までの距離 */
  range: number;
  /** このフレームで新たに発見した(小隊への伝達と「!」表示用) */
  spotted: boolean;
}

/** 狙撃の予告線 */
export interface Laser {
  angle: number;
  /** 狙った点までの距離 */
  range: number;
  /** 0〜1。1 で発砲 */
  progress: number;
  /** 狙いが固定された */
  locked: boolean;
}

const DEG = Math.PI / 180;
/** 経由点に着いたとみなす距離(px) */
const ARRIVE = 14;

/** 発見や居場所を伝え合う小隊。倒れた敵は抜ける */
export class SquadLink {
  readonly brains: EnemyBrain[] = [];

  remove(brain: EnemyBrain): void {
    const i = this.brains.indexOf(brain);
    if (i >= 0) this.brains.splice(i, 1);
  }
}

/**
 * 敵の状態機械: 巡回 → 発見 → 交戦 → 見失い(捜索)→ 巡回。
 * 交戦中の動きだけを種類ごとに実装する。描画には依存しない。
 */
export abstract class EnemyBrain {
  state: EnemyState = 'patrol';
  /** 向き(ラジアン) */
  facing: number;

  protected readonly intent: EnemyIntent = { vx: 0, vy: 0, action: 'none', angle: 0, range: 0, spotted: false };
  /** 予告線を出している間だけ値が入る(狙撃役のみ) */
  laser: Laser | null = null;
  /** 殴る前の振りかぶり 0〜1(近接役のみ) */
  windup = 0;

  protected readonly lastKnown: Point;
  /** 自分の位置(仲間が立ち位置を決めるのに使う) */
  readonly at: Point;
  protected stateMs = 0;
  protected unseenMs = 0;
  private path: Point[] = [];
  private repathMs = 0;
  private waitMs: number;
  protected strafeDir: 1 | -1 = 1;

  constructor(
    protected readonly def: EnemyDef,
    protected readonly home: Point,
    protected readonly map: MapData,
    private readonly nav: NavGrid,
    protected readonly rng: () => number,
    protected readonly threat: Threat,
    protected readonly squad: SquadLink,
  ) {
    squad.brains.push(this);
    this.at = { ...home };
    this.facing = rng() * Math.PI * 2;
    this.lastKnown = { ...home };
    this.waitMs = this.between(0, ENEMY_AI.patrolWaitMaxMs);
  }

  /** 仲間の発見や被弾で、相手の居場所を知らされる */
  alertTo(x: number, y: number): void {
    this.lastKnown.x = x;
    this.lastKnown.y = y;
    if (this.state === 'patrol' || this.state === 'search') this.enter('alert');
  }

  step(dtMs: number, self: Point, player: PlayerView): EnemyIntent {
    const out = this.intent;
    out.vx = out.vy = 0;
    out.action = 'none';
    out.spotted = false;
    this.stateMs += dtMs;
    this.at.x = self.x;
    this.at.y = self.y;

    const visible = this.canSee(self, player);
    if (visible) {
      this.lastKnown.x = player.x;
      this.lastKnown.y = player.y;
      this.unseenMs = 0;
      if (this.threat.skills.flank) this.report(player);
    } else {
      this.unseenMs += dtMs;
    }

    if (visible && (this.state === 'patrol' || this.state === 'search')) {
      out.spotted = true;
      this.enter('alert');
    }

    switch (this.state) {
      case 'patrol':
        this.patrol(dtMs, self);
        break;
      case 'alert':
        this.turnTo(this.angleTo(self, this.lastKnown), dtMs);
        if (this.stateMs >= this.def.reactionMs * this.threat.reaction) this.enter(visible ? 'combat' : 'search');
        break;
      case 'combat':
        this.combat(dtMs, self, visible, player);
        break;
      case 'search':
        this.search(dtMs, self);
        break;
    }
    return out;
  }

  protected enter(state: EnemyState): void {
    this.state = state;
    this.stateMs = 0;
    this.path = [];
    this.repathMs = 0;
    this.laser = null;
    this.windup = 0;
    if (state === 'combat') this.beginCombat();
  }

  protected abstract beginCombat(): void;
  protected abstract combat(dtMs: number, self: Point, visible: boolean, player: PlayerView): void;

  /** 見えている相手の居場所を、交戦中の仲間に伝え続ける。伝わっている間、仲間は見失わない */
  private report(player: Point): void {
    for (const mate of this.squad.brains) {
      if (mate === this || mate.state !== 'combat') continue;
      mate.lastKnown.x = player.x;
      mate.lastKnown.y = player.y;
      mate.unseenMs = 0;
    }
  }

  /** 見失った時の動き。しばらく見えなければ捜索に移る */
  protected loseSight(dtMs: number, self: Point): void {
    this.chase(dtMs, self, this.def.combatSpeed);
    if (this.unseenMs >= ENEMY_AI.loseSightMs) this.enter('search');
  }

  private canSee(self: Point, p: PlayerView): boolean {
    if (p.hidden) return false;
    const dist = Math.hypot(p.x - self.x, p.y - self.y);
    const engaged = this.state === 'combat' || this.state === 'alert';
    if (dist > (engaged ? this.def.loseRange : this.def.sightRange)) return false;
    if (!engaged && dist > ENEMY_AI.senseRange) {
      const off = Math.abs(wrapAngle(this.angleTo(self, p) - this.facing));
      if (off > (this.def.sightAngle / 2) * DEG) return false;
    }
    return this.map.hasLineOfSight(self.x, self.y, p.x, p.y);
  }

  private patrol(dtMs: number, self: Point): void {
    if (this.path.length === 0) {
      this.waitMs -= dtMs;
      if (this.waitMs > 0) return;
      this.waitMs = this.between(ENEMY_AI.patrolWaitMinMs, ENEMY_AI.patrolWaitMaxMs);
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * this.def.patrolRadius;
      const goal = { x: this.home.x + Math.cos(a) * r, y: this.home.y + Math.sin(a) * r };
      // 壁の向こうを選んだ時は動かず、次の機会を待つ
      if (this.map.hasLineOfSight(this.home.x, this.home.y, goal.x, goal.y)) {
        this.path = this.nav.findPath(self, goal);
      }
      return;
    }
    this.followPath(dtMs, self, this.def.patrolSpeed);
  }

  /** 最後に見た地点へ行き、見回して、いなければ巡回に戻る */
  protected search(dtMs: number, self: Point): void {
    const near = Math.hypot(this.lastKnown.x - self.x, this.lastKnown.y - self.y) < this.map.tileSize;
    if (!near && this.chase(dtMs, self, this.def.searchSpeed)) {
      this.stateMs = 0;
      return;
    }
    this.facing = wrapAngle(this.facing + (this.strafeDir * ENEMY_AI.searchTurnRate * DEG * dtMs) / 1000);
    if (this.stateMs >= ENEMY_AI.searchLookMs) {
      this.enter('patrol');
      this.path = this.nav.findPath(self, this.home);
    }
  }

  /** 最後に見た地点へ経路をたどる。たどり着ける経路がなければ false */
  protected chase(dtMs: number, self: Point, speed: number): boolean {
    return this.moveTo(dtMs, self, this.lastKnown, speed);
  }

  /** 行き先を変える前に呼び、前の経路を捨てる */
  protected dropPath(): void {
    this.path = [];
    this.repathMs = 0;
  }

  /** goal へ経路をたどる。着いたか、たどり着ける経路がなければ false。faceMove が false なら向きは変えない */
  protected moveTo(dtMs: number, self: Point, goal: Point, speed: number, faceMove = true): boolean {
    this.repathMs -= dtMs;
    if (this.repathMs <= 0) {
      this.repathMs = ENEMY_AI.repathMs;
      this.path = this.nav.findPath(self, goal);
    }
    if (this.path.length === 0) return false;
    this.followPath(dtMs, self, speed, faceMove);
    return true;
  }

  private followPath(dtMs: number, self: Point, speed: number, faceMove = true): void {
    const next = this.path[0];
    const dx = next.x - self.x;
    const dy = next.y - self.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= ARRIVE) {
      this.path.shift();
      return;
    }
    if (faceMove) this.turnTo(Math.atan2(dy, dx), dtMs);
    this.intent.vx = (dx / dist) * speed;
    this.intent.vy = (dy / dist) * speed;
  }

  protected turnTo(target: number, dtMs: number): void {
    const max = (this.def.turnRate * DEG * dtMs) / 1000;
    const diff = wrapAngle(target - this.facing);
    this.facing = wrapAngle(this.facing + Math.max(-max, Math.min(max, diff)));
  }

  /** center の周り range タイル以内の床のうち、条件に合うもの(中心の座標) */
  protected openTiles(center: Point, range: number, ok: (p: Point) => boolean): Point[] {
    const ts = this.map.tileSize;
    const cx = Math.floor(center.x / ts);
    const cy = Math.floor(center.y / ts);
    const found: Point[] = [];
    for (let ty = cy - range; ty <= cy + range; ty++) {
      for (let tx = cx - range; tx <= cx + range; tx++) {
        if (this.map.isWall(tx, ty)) continue;
        const p = this.map.tileCenter({ tx, ty });
        if (ok(p)) found.push(p);
      }
    }
    return found;
  }

  protected angleTo(a: Point, b: Point): number {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  protected between(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }
}

/** グラント: 距離を保ち、横に動きながら短い連射を繰り返す。覚えた動きに応じて、先読み・回り込み・壁に隠れるを加える */
class GruntBrain extends EnemyBrain {
  private strafeMs = 0;
  private burstLeft = 0;
  private burstMs = 0;
  /** 相手の速さを、少し前からならしたもの */
  private seenVx = 0;
  private seenVy = 0;
  /** 隠れに行く場所。隠れている間だけ値が入る */
  private cover: Point | null = null;
  private coverLeftMs = 0;
  /** 回り込む先 */
  private flankGoal: Point | null = null;
  private flankMs = 0;
  private flankedMs = 0;

  protected beginCombat(): void {
    // 小隊の全員が同時に撃ち始めないようにずらす
    this.burstLeft = GRUNT.burstCount;
    this.burstMs = this.between(0, GRUNT.burstPauseMinMs / 2);
    this.strafeMs = 0;
    this.cover = null;
    this.flankGoal = null;
    this.flankMs = 0;
    this.flankedMs = 0;
  }

  protected combat(dtMs: number, self: Point, visible: boolean, player: PlayerView): void {
    const smooth = Math.min(1, dtMs / GRUNT.leadSmoothMs);
    this.seenVx += (player.vx - this.seenVx) * smooth;
    this.seenVy += (player.vy - this.seenVy) * smooth;
    if (this.cover) {
      this.burstMs -= dtMs;
      this.hide(dtMs, self, visible, this.cover);
      return;
    }
    const flanking = this.stepFlank(dtMs, self, visible);
    if (!visible) {
      if (!flanking) this.loseSight(dtMs, self);
      else if (this.unseenMs >= ENEMY_AI.loseSightMs) this.enter('search');
      return;
    }
    const dx = this.lastKnown.x - self.x;
    const dy = this.lastKnown.y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.turnTo(Math.atan2(dy, dx), dtMs);
    if (!flanking) this.strafe(dtMs, dx / dist, dy / dist, dist);
    this.burstMs -= dtMs;
    if (this.burstMs <= 0 && dist <= GRUNT.range) this.shoot(self, dx, dy, dist, flanking);
  }

  private strafe(dtMs: number, nx: number, ny: number, dist: number): void {
    this.strafeMs -= dtMs;
    if (this.strafeMs <= 0) {
      this.strafeDir = this.rng() < 0.5 ? 1 : -1;
      this.strafeMs = this.between(GRUNT.strafeMinMs, GRUNT.strafeMaxMs);
    }
    const forward = dist > GRUNT.keepMax ? 1 : dist < GRUNT.keepMin ? -1 : 0;
    const mx = nx * forward - ny * this.strafeDir * GRUNT.strafeWeight;
    const my = ny * forward + nx * this.strafeDir * GRUNT.strafeWeight;
    const len = Math.hypot(mx, my);
    this.intent.vx = (mx / len) * this.def.combatSpeed;
    this.intent.vy = (my / len) * this.def.combatSpeed;
  }

  private shoot(self: Point, dx: number, dy: number, dist: number, flanking: boolean): void {
    // 1発ごとに見越す量を変える。まっすぐ動き続けると当たり、向きを変えれば避けられる
    const lead = this.threat.skills.lead ? (this.between(GRUNT.leadMin, GRUNT.leadMax) * dist) / GRUNT.bulletSpeed : 0;
    const aim = Math.atan2(dy + this.seenVy * lead, dx + this.seenVx * lead);
    this.intent.action = 'shoot';
    this.intent.angle = aim + ((this.rng() * 2 - 1) * GRUNT.spread * DEG) / 2;
    this.intent.range = dist;
    this.burstLeft--;
    if (this.burstLeft > 0) {
      this.burstMs = GRUNT.burstIntervalMs;
      return;
    }
    this.burstLeft = GRUNT.burstCount;
    this.burstMs = this.between(GRUNT.burstPauseMinMs, GRUNT.burstPauseMaxMs) * this.threat.interval;
    if (this.threat.skills.cover && !flanking) this.takeCover(self);
  }

  /** 近くに、相手から見えない床があれば隠れに行く */
  private takeCover(self: Point): void {
    const from = this.lastKnown;
    const spots = this.openTiles(self, GRUNT.coverTiles, (p) => !this.map.hasLineOfSight(from.x, from.y, p.x, p.y));
    if (spots.length === 0) return;
    const far = (p: Point) => Math.hypot(p.x - self.x, p.y - self.y);
    this.cover = spots.reduce((a, b) => (far(b) < far(a) ? b : a));
    this.coverLeftMs = GRUNT.coverMs;
    this.dropPath();
  }

  private hide(dtMs: number, self: Point, visible: boolean, cover: Point): void {
    this.coverLeftMs -= dtMs;
    const moving = this.moveTo(dtMs, self, cover, GRUNT.coverSpeed, false);
    this.turnTo(this.angleTo(self, this.lastKnown), dtMs);
    // 時間が来たか、回り込まれて丸見えなら、出て撃ち合う
    if (this.coverLeftMs > 0 && (moving || !visible)) return;
    this.cover = null;
    this.unseenMs = 0;
    this.burstMs = Math.max(this.burstMs, GRUNT.peekMs);
    this.dropPath();
  }

  /** 小隊のうち1体が、仲間と違う方向へ回り込む。回り込みの移動中なら true */
  private stepFlank(dtMs: number, self: Point, visible: boolean): boolean {
    const { brains } = this.squad;
    if (!this.threat.skills.flank || this.flankedMs >= GRUNT.flankMaxMs || brains.find((b) => b instanceof GruntBrain) !== this) return false;
    let mx = 0;
    let my = 0;
    for (const b of brains) {
      if (b === this || b.state !== 'combat') continue;
      const a = this.angleTo(this.lastKnown, b.at);
      mx += Math.cos(a);
      my += Math.sin(a);
    }
    // 引き付ける仲間がいなければ、普通に撃ち合う
    if (mx === 0 && my === 0) return false;
    const mates = Math.atan2(my, mx);
    const off = wrapAngle(this.angleTo(this.lastKnown, self) - mates);
    if (visible && Math.abs(off) >= GRUNT.flankDoneAngle * DEG) {
      this.flankGoal = null;
      return false;
    }

    this.flankMs -= dtMs;
    this.flankedMs += dtMs;
    if (this.flankMs <= 0) {
      this.flankMs = GRUNT.flankRetargetMs;
      this.flankGoal = this.pickFlank(self, off >= 0 ? 1 : -1);
      this.dropPath();
    }
    return this.flankGoal !== null && this.moveTo(dtMs, self, this.flankGoal, GRUNT.flankSpeed, !visible);
  }

  /** 相手との距離を保ったまま、周りを side の向きへ少し進んだ場所。相手の目の前を横切らないように円を描く */
  private pickFlank(self: Point, side: 1 | -1): Point | null {
    const { x, y } = this.lastKnown;
    const ts = this.map.tileSize;
    const dist = Math.hypot(self.x - x, self.y - y);
    const now = this.angleTo(this.lastKnown, self);
    for (const r of [Math.max(GRUNT.flankNear, Math.min(GRUNT.flankFar, dist)), GRUNT.flankFar, GRUNT.flankNear]) {
      const a = now + side * GRUNT.flankStep * DEG;
      const p = { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
      if (!this.map.isWall(Math.floor(p.x / ts), Math.floor(p.y / ts))) return p;
    }
    return null;
  }
}

/** ラッシャー: 突進し、振りかぶって殴る。殴った後は隙ができる。覚えると、左右に振れて近づく */
class RusherBrain extends EnemyBrain {
  private windupMs = 0;
  private recoverMs = 0;
  private weaveMs = 0;

  protected beginCombat(): void {
    this.windupMs = 0;
    this.recoverMs = 0;
    // 並んで来ても同じ動きにならないようにずらす
    this.weaveMs = this.between(0, RUSHER.weaveMs);
  }

  protected combat(dtMs: number, self: Point, visible: boolean): void {
    if (this.recoverMs > 0) {
      this.recoverMs -= dtMs;
      return;
    }
    const dx = this.lastKnown.x - self.x;
    const dy = this.lastKnown.y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    const reach = this.def.radius + PLAYER.radius + RUSHER.reach;

    // 振りかぶったら最後まで振り切る。その間に離れれば空振りになる
    if (this.windupMs > 0) {
      this.windupMs -= dtMs;
      this.windup = 1 - Math.max(0, this.windupMs) / RUSHER.windupMs;
      if (this.windupMs > 0) {
        this.intent.vx = Math.cos(this.facing) * RUSHER.lungeSpeed;
        this.intent.vy = Math.sin(this.facing) * RUSHER.lungeSpeed;
        return;
      }
      this.windup = 0;
      this.recoverMs = RUSHER.recoverMs * this.threat.interval;
      this.intent.angle = Math.atan2(dy, dx);
      this.intent.action = visible && dist <= reach + RUSHER.hitSlack ? 'melee' : 'swing';
      return;
    }

    if (!visible) {
      this.loseSight(dtMs, self);
      return;
    }
    this.turnTo(Math.atan2(dy, dx), dtMs);
    if (dist <= reach) {
      this.windupMs = RUSHER.windupMs;
      return;
    }
    let heading = Math.atan2(dy, dx);
    if (this.threat.skills.weave && dist > RUSHER.weaveUntil) {
      this.weaveMs += dtMs;
      heading += Math.sin((this.weaveMs / RUSHER.weaveMs) * Math.PI * 2) * RUSHER.weaveAngle * DEG;
    }
    this.intent.vx = Math.cos(heading) * this.def.combatSpeed;
    this.intent.vy = Math.sin(heading) * this.def.combatSpeed;
  }
}

/** マークスマン: その場で予告線を出し、狙いを固定してから撃つ。覚えると、撃つたびに持ち場の周りで場所を変える */
class MarksmanBrain extends EnemyBrain {
  private aimMs = 0;
  private cooldownMs = 0;
  /** 次に撃つ場所。移っている間だけ値が入る */
  private nextSpot: Point | null = null;

  protected beginCombat(): void {
    this.aimMs = 0;
    this.cooldownMs = 0;
    this.nextSpot = null;
  }

  protected combat(dtMs: number, self: Point, visible: boolean): void {
    const dx = this.lastKnown.x - self.x;
    const dy = this.lastKnown.y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    const toPlayer = Math.atan2(dy, dx);
    this.cooldownMs -= dtMs;

    if (this.laser) {
      const { laser } = this;
      this.aimMs += dtMs;
      laser.progress = Math.min(1, this.aimMs / MARKSMAN.aimMs);
      laser.locked = this.aimMs >= MARKSMAN.aimMs - MARKSMAN.lockMs;
      if (!laser.locked) {
        if (this.unseenMs > MARKSMAN.holdUnseenMs) {
          this.laser = null;
          return;
        }
        this.facing = toPlayer;
        laser.angle = toPlayer;
        laser.range = dist;
      }
      if (laser.progress < 1) return;
      this.intent.action = 'shoot';
      this.intent.angle = laser.angle;
      this.intent.range = laser.range;
      this.laser = null;
      this.cooldownMs = MARKSMAN.cooldownMs * this.threat.interval;
      if (this.threat.skills.relocate) this.pickSpot(self);
      return;
    }

    if (this.nextSpot) {
      const moving = this.moveTo(dtMs, self, this.nextSpot, MARKSMAN.relocateSpeed, !visible);
      if (visible) this.turnTo(toPlayer, dtMs);
      // 着くか、撃てる状態になったら、そこで狙い始める
      if (moving && !(visible && this.cooldownMs <= 0)) return;
      this.nextSpot = null;
      this.unseenMs = 0;
      return;
    }

    if (!visible) {
      // 持ち場を離れて追いかけない
      if (this.unseenMs >= ENEMY_AI.loseSightMs) this.enter('search');
      return;
    }
    this.turnTo(toPlayer, dtMs);
    if (dist < MARKSMAN.keepMin) {
      this.intent.vx = (-dx / dist) * this.def.combatSpeed;
      this.intent.vy = (-dy / dist) * this.def.combatSpeed;
    }
    if (this.cooldownMs <= 0 && dist <= MARKSMAN.range) {
      this.aimMs = 0;
      this.laser = { angle: toPlayer, range: dist, progress: 0, locked: false };
      this.intent.action = 'aim';
    }
  }

  /** 相手を見通せる、今とは違う場所を選ぶ。持ち場からは離れすぎない */
  private pickSpot(self: Point): void {
    const p = this.lastKnown;
    const spots = this.openTiles(this.home, Math.ceil(MARKSMAN.relocateRadius / this.map.tileSize), (q) => {
      const away = Math.hypot(q.x - p.x, q.y - p.y);
      return (
        Math.hypot(q.x - this.home.x, q.y - this.home.y) <= MARKSMAN.relocateRadius &&
        Math.hypot(q.x - self.x, q.y - self.y) >= MARKSMAN.relocateMin &&
        away >= MARKSMAN.keepMin &&
        away <= MARKSMAN.range &&
        this.map.hasLineOfSight(q.x, q.y, p.x, p.y)
      );
    });
    if (spots.length === 0) return;
    this.nextSpot = spots[Math.floor(this.rng() * spots.length)];
    this.dropPath();
  }

  /** 持ち場から、最後に見た方向を見張る */
  protected override search(dtMs: number, self: Point): void {
    this.turnTo(this.angleTo(self, this.lastKnown), dtMs);
    if (this.stateMs >= ENEMY_AI.searchLookMs) this.enter('patrol');
  }
}

const BRAINS = { grunt: GruntBrain, rusher: RusherBrain, marksman: MarksmanBrain };

export function createBrain(
  kind: EnemyKind,
  home: Point,
  map: MapData,
  nav: NavGrid,
  rng: () => number,
  threat: Threat,
  squad: SquadLink,
): EnemyBrain {
  return new BRAINS[kind](ENEMIES[kind], home, map, nav, rng, threat, squad);
}

/** 角度を -π〜π に収める */
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
