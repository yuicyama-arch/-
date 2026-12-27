import { GRUNT } from '../config/balance';
import type { MapData } from '../world/MapData';
import type { NavGrid, Point } from './NavGrid';

export type GruntState = 'patrol' | 'alert' | 'combat' | 'search';

/** 敵AIから見たプレイヤーの状況 */
export interface PlayerView extends Point {
  /** 茂みに隠れている、または倒れているなど、視認できない状態 */
  hidden: boolean;
}

/** 1フレーム分の行動。移動と発砲の実行は呼び出し側で行う */
export interface GruntIntent {
  vx: number;
  vy: number;
  shoot: boolean;
  /** このフレームで新たに発見した(小隊への伝達と「!」表示用) */
  spotted: boolean;
}

const DEG = Math.PI / 180;
/** 経由点に着いたとみなす距離(px) */
const ARRIVE = 14;

/**
 * グラントの状態機械: 巡回 → 発見 → 交戦 → 見失い(捜索)→ 巡回。
 * 描画には依存しない。
 */
export class GruntBrain {
  state: GruntState = 'patrol';
  /** 向き(ラジアン) */
  facing: number;

  private readonly intent: GruntIntent = { vx: 0, vy: 0, shoot: false, spotted: false };
  private readonly lastKnown: Point;
  private stateMs = 0;
  private unseenMs = 0;
  private path: Point[] = [];
  private repathMs = 0;
  private waitMs: number;
  private strafeDir: 1 | -1 = 1;
  private strafeMs = 0;
  private burstLeft = 0;
  private burstMs = 0;

  constructor(
    private readonly home: Point,
    private readonly map: MapData,
    private readonly nav: NavGrid,
    private readonly rng: () => number,
  ) {
    this.facing = rng() * Math.PI * 2;
    this.lastKnown = { ...home };
    this.waitMs = this.between(0, GRUNT.patrolWaitMaxMs);
  }

  /** 仲間の発見や被弾で、相手の居場所を知らされる */
  alertTo(x: number, y: number): void {
    this.lastKnown.x = x;
    this.lastKnown.y = y;
    if (this.state === 'patrol' || this.state === 'search') this.enter('alert');
  }

  step(dtMs: number, self: Point, player: PlayerView): GruntIntent {
    const out = this.intent;
    out.vx = out.vy = 0;
    out.shoot = out.spotted = false;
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
        if (this.stateMs >= GRUNT.reactionMs) this.enter(visible ? 'combat' : 'search');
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

  private enter(state: GruntState): void {
    this.state = state;
    this.stateMs = 0;
    this.path = [];
    this.repathMs = 0;
    if (state === 'combat') {
      // 小隊の全員が同時に撃ち始めないようにずらす
      this.burstLeft = GRUNT.burstCount;
      this.burstMs = this.between(0, GRUNT.burstPauseMinMs / 2);
      this.strafeMs = 0;
    }
  }

  private canSee(self: Point, p: PlayerView): boolean {
    if (p.hidden) return false;
    const dist = Math.hypot(p.x - self.x, p.y - self.y);
    const engaged = this.state === 'combat' || this.state === 'alert';
    if (dist > (engaged ? GRUNT.loseRange : GRUNT.sightRange)) return false;
    if (!engaged && dist > GRUNT.senseRange) {
      const off = Math.abs(wrapAngle(this.angleTo(self, p) - this.facing));
      if (off > (GRUNT.sightAngle / 2) * DEG) return false;
    }
    return this.map.hasLineOfSight(self.x, self.y, p.x, p.y);
  }

  private patrol(dtMs: number, self: Point): void {
    if (this.path.length === 0) {
      this.waitMs -= dtMs;
      if (this.waitMs > 0) return;
      this.waitMs = this.between(GRUNT.patrolWaitMinMs, GRUNT.patrolWaitMaxMs);
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * GRUNT.patrolRadius;
      const goal = { x: this.home.x + Math.cos(a) * r, y: this.home.y + Math.sin(a) * r };
      // 壁の向こうを選んだ時は動かず、次の機会を待つ
      if (this.map.hasLineOfSight(this.home.x, this.home.y, goal.x, goal.y)) {
        this.path = this.nav.findPath(self, goal);
      }
      return;
    }
    this.followPath(dtMs, self, GRUNT.patrolSpeed);
  }

  private combat(dtMs: number, self: Point, visible: boolean): void {
    if (!visible) {
      this.chase(dtMs, self, GRUNT.combatSpeed);
      if (this.unseenMs >= GRUNT.loseSightMs) this.enter('search');
      return;
    }

    const dx = this.lastKnown.x - self.x;
    const dy = this.lastKnown.y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.turnTo(Math.atan2(dy, dx), dtMs);

    // 距離を保ちながら横に動く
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
    this.intent.vx = (mx / len) * GRUNT.combatSpeed;
    this.intent.vy = (my / len) * GRUNT.combatSpeed;

    this.burstMs -= dtMs;
    if (this.burstMs > 0 || dist > GRUNT.range) return;
    this.intent.shoot = true;
    this.burstLeft--;
    if (this.burstLeft > 0) {
      this.burstMs = GRUNT.burstIntervalMs;
    } else {
      this.burstLeft = GRUNT.burstCount;
      this.burstMs = this.between(GRUNT.burstPauseMinMs, GRUNT.burstPauseMaxMs);
    }
  }

  /** 最後に見た地点へ行き、見回して、いなければ巡回に戻る */
  private search(dtMs: number, self: Point): void {
    const near = Math.hypot(this.lastKnown.x - self.x, this.lastKnown.y - self.y) < this.map.tileSize;
    if (!near && this.chase(dtMs, self, GRUNT.searchSpeed)) {
      this.stateMs = 0;
      return;
    }
    this.facing = wrapAngle(this.facing + (this.strafeDir * GRUNT.searchTurnRate * DEG * dtMs) / 1000);
    if (this.stateMs >= GRUNT.searchLookMs) {
      this.enter('patrol');
      this.path = this.nav.findPath(self, this.home);
    }
  }

  /** 最後に見た地点へ経路をたどる。たどり着ける経路がなければ false */
  private chase(dtMs: number, self: Point, speed: number): boolean {
    this.repathMs -= dtMs;
    if (this.repathMs <= 0) {
      this.repathMs = GRUNT.repathMs;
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

  private turnTo(target: number, dtMs: number): void {
    const max = (GRUNT.turnRate * DEG * dtMs) / 1000;
    const diff = wrapAngle(target - this.facing);
    this.facing = wrapAngle(this.facing + Math.max(-max, Math.min(max, diff)));
  }

  private angleTo(a: Point, b: Point): number {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  private between(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }
}

/** 角度を -π〜π に収める */
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
