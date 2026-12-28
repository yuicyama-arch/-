import { ENEMIES, ENEMY_AI, GRUNT, MARKSMAN, PLAYER, RUSHER, type EnemyDef, type EnemyKind } from '../config/balance';
import type { MapData } from '../world/MapData';
import type { Threat } from './Levels';
import type { NavGrid, Point } from './NavGrid';

export type EnemyState = 'patrol' | 'alert' | 'combat' | 'search';

/** 敵AIから見たプレイヤーの状況 */
export interface PlayerView extends Point {
  /** 茂みに隠れている、または倒れているなど、視認できない状態 */
  hidden: boolean;
}

/** 1フレーム分の行動。移動と発砲の実行は呼び出し側で行う */
export interface EnemyIntent {
  vx: number;
  vy: number;
  /**
   * このフレームで起きたこと。shoot は angle の方向へ発砲、swing は空振り、melee は命中。
   * aim は狙撃の予告開始、charge は突進開始(どちらも音の合図用)
   */
  action: 'none' | 'shoot' | 'swing' | 'melee' | 'aim' | 'charge';
  angle: number;
  /** このフレームで新たに発見した(小隊への伝達と「!」表示用) */
  spotted: boolean;
}

/** 狙撃の予告線 */
export interface Laser {
  angle: number;
  /** 0〜1。1 で発砲 */
  progress: number;
  /** 狙いが固定された */
  locked: boolean;
}

const DEG = Math.PI / 180;
/** 経由点に着いたとみなす距離(px) */
const ARRIVE = 14;

/**
 * 敵の状態機械: 巡回 → 発見 → 交戦 → 見失い(捜索)→ 巡回。
 * 交戦中の動きだけを種類ごとに実装する。描画には依存しない。
 */
export abstract class EnemyBrain {
  state: EnemyState = 'patrol';
  /** 向き(ラジアン) */
  facing: number;

  protected readonly intent: EnemyIntent = { vx: 0, vy: 0, action: 'none', angle: 0, spotted: false };
  /** 予告線を出している間だけ値が入る(狙撃役のみ) */
  laser: Laser | null = null;
  /** 殴る前の振りかぶり 0〜1(近接役のみ) */
  windup = 0;

  protected readonly lastKnown: Point;
  protected stateMs = 0;
  protected unseenMs = 0;
  private path: Point[] = [];
  private repathMs = 0;
  private waitMs: number;
  protected strafeDir: 1 | -1 = 1;

  constructor(
    protected readonly def: EnemyDef,
    private readonly home: Point,
    private readonly map: MapData,
    private readonly nav: NavGrid,
    protected readonly rng: () => number,
    protected readonly threat: Threat,
  ) {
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

    const visible = this.canSee(self, player);
    if (visible) {
      this.lastKnown.x = player.x;
      this.lastKnown.y = player.y;
      this.unseenMs = 0;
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
        this.combat(dtMs, self, visible);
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
  protected abstract combat(dtMs: number, self: Point, visible: boolean): void;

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
    this.repathMs -= dtMs;
    if (this.repathMs <= 0) {
      this.repathMs = ENEMY_AI.repathMs;
      this.path = this.nav.findPath(self, this.lastKnown);
    }
    if (this.path.length === 0) return false;
    this.followPath(dtMs, self, speed);
    return true;
  }

  private followPath(dtMs: number, self: Point, speed: number): void {
    const next = this.path[0];
    const dx = next.x - self.x;
    const dy = next.y - self.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= ARRIVE) {
      this.path.shift();
      return;
    }
    this.turnTo(Math.atan2(dy, dx), dtMs);
    this.intent.vx = (dx / dist) * speed;
    this.intent.vy = (dy / dist) * speed;
  }

  protected turnTo(target: number, dtMs: number): void {
    const max = (this.def.turnRate * DEG * dtMs) / 1000;
    const diff = wrapAngle(target - this.facing);
    this.facing = wrapAngle(this.facing + Math.max(-max, Math.min(max, diff)));
  }

  protected angleTo(a: Point, b: Point): number {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  protected between(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }
}

/** グラント: 距離を保ち、横に動きながら短い連射を繰り返す */
class GruntBrain extends EnemyBrain {
  private strafeMs = 0;
  private burstLeft = 0;
  private burstMs = 0;

  protected beginCombat(): void {
    // 小隊の全員が同時に撃ち始めないようにずらす
    this.burstLeft = GRUNT.burstCount;
    this.burstMs = this.between(0, GRUNT.burstPauseMinMs / 2);
    this.strafeMs = 0;
  }

  protected combat(dtMs: number, self: Point, visible: boolean): void {
    if (!visible) {
      this.loseSight(dtMs, self);
      return;
    }
    const dx = this.lastKnown.x - self.x;
    const dy = this.lastKnown.y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.turnTo(Math.atan2(dy, dx), dtMs);

    this.strafeMs -= dtMs;
    if (this.strafeMs <= 0) {
      this.strafeDir = this.rng() < 0.5 ? 1 : -1;
      this.strafeMs = this.between(GRUNT.strafeMinMs, GRUNT.strafeMaxMs);
    }
    const nx = dx / dist;
    const ny = dy / dist;
    const forward = dist > GRUNT.keepMax ? 1 : dist < GRUNT.keepMin ? -1 : 0;
    const mx = nx * forward - ny * this.strafeDir * GRUNT.strafeWeight;
    const my = ny * forward + nx * this.strafeDir * GRUNT.strafeWeight;
    const len = Math.hypot(mx, my);
    this.intent.vx = (mx / len) * this.def.combatSpeed;
    this.intent.vy = (my / len) * this.def.combatSpeed;

    this.burstMs -= dtMs;
    if (this.burstMs > 0 || dist > GRUNT.range) return;
    this.intent.action = 'shoot';
    this.intent.angle = Math.atan2(dy, dx) + ((this.rng() * 2 - 1) * GRUNT.spread * DEG) / 2;
    this.burstLeft--;
    if (this.burstLeft > 0) {
      this.burstMs = GRUNT.burstIntervalMs;
    } else {
      this.burstLeft = GRUNT.burstCount;
      this.burstMs = this.between(GRUNT.burstPauseMinMs, GRUNT.burstPauseMaxMs) * this.threat.interval;
    }
  }
}

/** ラッシャー: 一直線に突進し、振りかぶって殴る。殴った後は隙ができる */
class RusherBrain extends EnemyBrain {
  private windupMs = 0;
  private recoverMs = 0;

  protected beginCombat(): void {
    this.windupMs = 0;
    this.recoverMs = 0;
    this.intent.action = 'charge';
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
    this.intent.vx = (dx / dist) * this.def.combatSpeed;
    this.intent.vy = (dy / dist) * this.def.combatSpeed;
  }
}

/** マークスマン: その場で予告線を出し、狙いを固定してから撃つ */
class MarksmanBrain extends EnemyBrain {
  private aimMs = 0;
  private cooldownMs = 0;

  protected beginCombat(): void {
    this.aimMs = 0;
    this.cooldownMs = 0;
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
      }
      if (laser.progress < 1) return;
      this.intent.action = 'shoot';
      this.intent.angle = laser.angle;
      this.laser = null;
      this.cooldownMs = MARKSMAN.cooldownMs * this.threat.interval;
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
      this.laser = { angle: toPlayer, progress: 0, locked: false };
      this.intent.action = 'aim';
    }
  }

  /** 持ち場から、最後に見た方向を見張る */
  protected override search(dtMs: number, self: Point): void {
    this.turnTo(this.angleTo(self, this.lastKnown), dtMs);
    if (this.stateMs >= ENEMY_AI.searchLookMs) this.enter('patrol');
  }
}

const BRAINS = { grunt: GruntBrain, rusher: RusherBrain, marksman: MarksmanBrain };

export function createBrain(kind: EnemyKind, home: Point, map: MapData, nav: NavGrid, rng: () => number, threat: Threat): EnemyBrain {
  return new BRAINS[kind](ENEMIES[kind], home, map, nav, rng, threat);
}

/** 角度を -π〜π に収める */
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
