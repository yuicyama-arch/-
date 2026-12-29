import { ENEMIES, ENEMY_AI, GRUNT, MARKSMAN, PLAYER, RUSHER, type EnemyDef, type EnemyKind } from '../config/balance';
import type { MapData } from '../world/MapData';
import type { Threat } from './Levels';
import type { NavGrid, Point } from './NavGrid';

export type EnemyState = 'patrol' | 'alert' | 'combat' | 'search';

/** 敵AIから見たプレイヤーの状況 */
export interface PlayerView extends Point {
  /** 茂みに隠れている、または倒れているなど、視認できない状態 */
  hidden: boolean;
  /** 茂みに隠れている(hidden のうち、近づけば気づけるもの) */
  inBush: boolean;
  /** 照準線を出している向き(ラジアン)。出していなければ null */
  aim: number | null;
  reloading: boolean;
  /** 残り HP の割合 0〜1 */
  health: number;
  /** プレイヤーの画面に映っている範囲(マップ上の座標) */
  readonly screen: { left: number; top: number; right: number; bottom: number };
  /** 実際に動いた速さ(px/s)。動く先を読むのに使う。壁に押し付けている間は、スティックを倒していても 0 になる */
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
  /** 照準線を向けられ続けている時間、避けている残り時間、次に避けられるまでの時間 */
  private aimedMs = 0;
  private dodgeMs = 0;
  private dodgeRestMs = 0;
  protected dodgeAngle = 0;
  /** 自分の位置(仲間が立ち位置を決めるのに使う) */
  readonly at: Point;
  protected stateMs = 0;
  protected unseenMs = 0;
  /** 相手の画面に映っている */
  protected shown = false;
  private path: Point[] = [];
  private repathMs = 0;
  private waitMs: number;
  /** 新しい持ち場(脱出の扉のそば)へ向かっている */
  private rallying = false;
  protected strafeDir: 1 | -1 = 1;
  /** 相手の速さを、少し前からならしたもの */
  protected seenVx = 0;
  protected seenVy = 0;

  constructor(
    protected readonly def: EnemyDef,
    protected home: Point,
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

  /** 相手を見て撃ち合っている(仲間の知らせで居場所を知っている時も含む) */
  get engaging(): boolean {
    return this.state === 'combat' && this.unseenMs === 0;
  }

  /** 仲間の発見や被弾で、相手の居場所を知らされる */
  alertTo(x: number, y: number): void {
    this.lastKnown.x = x;
    this.lastKnown.y = y;
    if (this.state === 'patrol' || this.state === 'search') this.enter('alert');
  }

  /** 銃声を聞いた。探している最中なら、立ち止まらずに行き先だけを変える */
  hear(x: number, y: number): void {
    this.lastKnown.x = x;
    this.lastKnown.y = y;
    if (this.state === 'patrol') this.enter('alert');
    else if (this.state === 'search') this.stateMs = 0;
  }

  /** 持ち場を post に移し、そこへ向かう。途中で相手を見つければ戦い、銃声を聞けば確かめに行って、その後また向かう */
  rally(post: Point): void {
    this.home = post;
    this.rallying = true;
    if (this.state === 'search' || (this.state === 'alert' && this.unseenMs > 0)) this.enter('patrol');
    else if (this.state === 'patrol') this.dropPath();
  }

  step(dtMs: number, self: Point, player: PlayerView): EnemyIntent {
    const out = this.intent;
    out.vx = out.vy = 0;
    out.action = 'none';
    out.spotted = false;
    this.stateMs += dtMs;
    this.at.x = self.x;
    this.at.y = self.y;

    this.shown = this.onScreen(self, player);
    const visible = this.canSee(self, player);
    if (visible) {
      this.lastKnown.x = player.x;
      this.lastKnown.y = player.y;
      this.unseenMs = 0;
      const smooth = Math.min(1, dtMs / GRUNT.leadSmoothMs);
      this.seenVx += (player.vx - this.seenVx) * smooth;
      this.seenVy += (player.vy - this.seenVy) * smooth;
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
    this.aimedMs = 0;
    this.dodgeMs = 0;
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
    this.chase(dtMs, self, this.pace(this.def.combatSpeed));
    if (this.unseenMs >= ENEMY_AI.loseSightMs) this.enter('search');
  }

  /** 相手が今の動きを sec 秒続けた時に、動く分。壁の先までは読まない */
  protected ahead(sec: number): Point {
    if (sec === 0) return { x: 0, y: 0 };
    const { x, y } = this.lastKnown;
    const to = this.map.walk(this.lastKnown, this.seenVx * sec, this.seenVy * sec);
    return { x: to.x - x, y: to.y - y };
  }

  private onScreen(self: Point, { screen }: PlayerView): boolean {
    const m = ENEMY_AI.screenInset;
    return self.x >= screen.left + m && self.x <= screen.right - m && self.y >= screen.top + m && self.y <= screen.bottom - m;
  }

  /** 相手から見て angle の方向で、画面に映っていられる一番遠い距離 */
  protected screenReach(player: PlayerView, angle: number): number {
    const { screen } = player;
    const m = ENEMY_AI.screenInset;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x = cos > 0 ? (screen.right - m - player.x) / cos : cos < 0 ? (screen.left + m - player.x) / cos : Infinity;
    const y = sin > 0 ? (screen.bottom - m - player.y) / sin : sin < 0 ? (screen.top + m - player.y) / sin : Infinity;
    return Math.max(ENEMY_AI.screenNear, Math.min(x, y));
  }

  private canSee(self: Point, p: PlayerView): boolean {
    const dist = Math.hypot(p.x - self.x, p.y - self.y);
    if (p.hidden) {
      const hunting = p.inBush && this.threat.skills.hunt && this.state !== 'patrol' && dist <= ENEMY_AI.huntRange;
      if (!hunting) return false;
    }
    const engaged = this.state === 'combat' || this.state === 'alert';
    if (dist > (engaged ? this.def.loseRange : this.def.sightRange)) return false;
    if (!engaged && this.def.fair && !this.shown) return false;
    if (!engaged && dist > ENEMY_AI.senseRange) {
      const off = Math.abs(wrapAngle(this.angleTo(self, p) - this.facing));
      if (off > (this.def.sightAngle / 2) * DEG) return false;
    }
    return this.map.hasLineOfSight(self.x, self.y, p.x, p.y);
  }

  private patrol(dtMs: number, self: Point): void {
    if (this.rallying) {
      this.rallying = this.moveTo(dtMs, self, this.home, this.pace(this.def.searchSpeed));
      return;
    }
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
    this.followPath(dtMs, self, this.pace(this.def.patrolSpeed));
  }

  /** 最後に見た地点へ行き、見回して、いなければ巡回に戻る */
  protected search(dtMs: number, self: Point): void {
    const near = Math.hypot(this.lastKnown.x - self.x, this.lastKnown.y - self.y) < this.map.tileSize;
    if (!near && this.chase(dtMs, self, this.pace(this.def.searchSpeed))) {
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

  /** 照準線を向けられ続けたら、線から離れる側へ短く跳ぶ。避けている間は true */
  protected stepDodge(dtMs: number, self: Point, player: PlayerView, dist: number, speed: number): boolean {
    if (!this.threat.skills.dodge) return false;
    if (this.dodgeMs > 0) {
      this.dodgeMs -= dtMs;
      return true;
    }
    this.dodgeRestMs -= dtMs;
    const off = player.aim === null ? Math.PI : wrapAngle(this.angleTo(player, self) - player.aim);
    const aside = Math.sin(off) * dist;
    this.aimedMs = Math.abs(off) < Math.PI / 2 && Math.abs(aside) < ENEMY_AI.dodgeWidth ? this.aimedMs + dtMs : 0;
    if (player.aim === null || this.dodgeRestMs > 0 || this.aimedMs < ENEMY_AI.dodgeReactMs) return false;

    // 線から離れる側が壁なら、反対側へ
    const away = player.aim + (Math.PI / 2) * (aside >= 0 ? 1 : -1);
    const step = (speed * ENEMY_AI.dodgeMs) / 1000 + this.def.radius;
    const open = [away, away + Math.PI].find((a) => this.map.hasLineOfSight(self.x, self.y, self.x + Math.cos(a) * step, self.y + Math.sin(a) * step));
    this.aimedMs = 0;
    this.dodgeRestMs = ENEMY_AI.dodgeRestMs;
    if (open === undefined) return false;
    this.dodgeAngle = open;
    this.dodgeMs = ENEMY_AI.dodgeMs;
    return true;
  }

  /** 畳みかける好機(相手がリロード中か、弱っている) */
  protected sensesChance(player: PlayerView): boolean {
    return this.threat.skills.press && (player.reloading || player.health < ENEMY_AI.weakHp);
  }

  /** レベルに合わせた移動の速さ */
  protected pace(speed: number): number {
    return speed * this.threat.speed;
  }

  protected angleTo(a: Point, b: Point): number {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  protected between(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }
}

/** グラント: 距離を保ち、横に動きながら短い連射を繰り返す。覚えた動き(EnemySkill)に応じて、立ち回りを加える */
class GruntBrain extends EnemyBrain {
  private strafeMs = 0;
  private burstLeft = 0;
  private burstMs = 0;
  /** 隠れに行く場所。隠れている間だけ値が入る */
  private cover: Point | null = null;
  private coverLeftMs = 0;
  /** 回り込む先 */
  private flankGoal: Point | null = null;
  private flankMs = 0;
  private flankedMs = 0;

  private get burstSize(): number {
    return Math.round(GRUNT.burstCount * this.threat.burst);
  }

  protected beginCombat(): void {
    // 小隊の全員が同時に撃ち始めないようにずらす
    this.burstLeft = this.burstSize;
    this.burstMs = this.between(0, GRUNT.burstPauseMinMs / 2) * this.threat.interval;
    this.strafeMs = 0;
    this.cover = null;
    this.flankGoal = null;
    this.flankMs = 0;
    this.flankedMs = 0;
  }

  protected combat(dtMs: number, self: Point, visible: boolean, player: PlayerView): void {
    const pressing = visible && this.sensesChance(player);
    if (pressing) this.burstMs = Math.min(this.burstMs, GRUNT.burstPauseMinMs * this.threat.interval * GRUNT.pressPauseMul);
    if (this.cover && pressing) this.leaveCover();
    if (this.cover) {
      this.burstMs -= dtMs;
      this.hide(dtMs, self, visible, this.cover);
      return;
    }
    const flanking = this.stepFlank(dtMs, self, visible, player);
    if (!visible) {
      if (this.blindFire(dtMs, self, player)) return;
      if (this.sensesChance(player) && this.unseenMs < GRUNT.pressChaseMs) {
        this.moveTo(dtMs, self, this.lastKnown, this.pace(GRUNT.pressSpeed));
        return;
      }
      if (!flanking) this.loseSight(dtMs, self);
      else if (this.unseenMs >= ENEMY_AI.loseSightMs) this.enter('search');
      return;
    }
    const dx = this.lastKnown.x - self.x;
    const dy = this.lastKnown.y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.turnTo(Math.atan2(dy, dx), dtMs);
    if (this.stepDodge(dtMs, self, player, dist, GRUNT.dodgeSpeed)) {
      this.intent.vx = Math.cos(this.dodgeAngle) * GRUNT.dodgeSpeed;
      this.intent.vy = Math.sin(this.dodgeAngle) * GRUNT.dodgeSpeed;
    } else if (!flanking) {
      this.strafe(dtMs, dx / dist, dy / dist, dist, player);
    }
    this.burstMs -= dtMs;
    if (this.burstMs <= 0 && this.shown && dist <= GRUNT.range) this.shoot(self, dx, dy, dist, flanking);
  }

  /** 相手が茂みに逃げ込んだら、しばらくその茂みに撃ち込む。撃ち込んでいる間は true */
  private blindFire(dtMs: number, self: Point, player: PlayerView): boolean {
    const { x, y } = this.lastKnown;
    if (!this.threat.skills.hunt || this.unseenMs > GRUNT.blindFireMs) return false;
    if (!this.map.isBushAt(x, y) || !this.map.hasLineOfSight(self.x, self.y, x, y)) return false;
    const dx = x - self.x;
    const dy = y - self.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.turnTo(Math.atan2(dy, dx), dtMs);
    this.strafe(dtMs, dx / dist, dy / dist, dist, player);
    this.burstMs -= dtMs;
    if (this.burstMs <= 0 && this.shown && dist <= GRUNT.range) this.shoot(self, dx, dy, dist, true, GRUNT.blindSpreadMul);
    return true;
  }

  private strafe(dtMs: number, nx: number, ny: number, dist: number, player: PlayerView): void {
    const { dodge: nimble, spacing } = this.threat.skills;
    this.strafeMs -= dtMs;
    if (this.strafeMs <= 0) {
      this.strafeDir = this.rng() < 0.5 ? 1 : -1;
      this.strafeMs = this.between(GRUNT.strafeMinMs, GRUNT.strafeMaxMs) * (nimble ? GRUNT.dodgeSwitchMul : 1);
    }
    const [near, far] = spacing ? [GRUNT.spacingMin, GRUNT.spacingMax] : [GRUNT.keepMin, GRUNT.keepMax];
    // 画面の外へは下がらず、外にいれば映る所まで出てくる
    const reach = this.screenReach(player, Math.atan2(-ny, -nx));
    const outside = !this.shown;
    const forward = outside || dist > Math.min(far, reach) ? 1 : dist < Math.min(near, reach - GRUNT.screenSlack) ? -1 : 0;
    const side = outside ? 0 : this.strafeDir * GRUNT.strafeWeight;
    const mx = nx * forward - ny * side;
    const my = ny * forward + nx * side;
    const len = Math.hypot(mx, my);
    const speed = this.pace(outside ? GRUNT.screenSpeed : this.def.combatSpeed * (nimble ? GRUNT.dodgeStrafeMul : 1));
    this.intent.vx = (mx / len) * speed;
    this.intent.vy = (my / len) * speed;
  }

  /** moving は、隠れずに動き続ける時に true */
  private shoot(self: Point, dx: number, dy: number, dist: number, moving: boolean, spreadMul = 1): void {
    // 1発ごとに見越す量を変える。まっすぐ動き続けると当たり、向きを変えれば避けられる
    const flight = dist / (GRUNT.bulletSpeed * this.threat.bulletSpeed);
    const { skills } = this.threat;
    const sweep = (this.burstLeft - this.rng()) / this.burstSize;
    const ratio = skills.sharp ? GRUNT.sharpMin + (GRUNT.sharpMax - GRUNT.sharpMin) * sweep : this.between(GRUNT.leadMin, GRUNT.leadMax);
    const lead = skills.lead ? ratio * flight : 0;
    const ahead = this.ahead(lead);
    const aim = Math.atan2(dy + ahead.y, dx + ahead.x);
    this.intent.action = 'shoot';
    this.intent.angle = aim + ((this.rng() * 2 - 1) * GRUNT.spread * this.threat.spread * spreadMul * DEG) / 2;
    this.intent.range = dist;
    this.burstLeft--;
    if (this.burstLeft > 0) {
      this.burstMs = GRUNT.burstIntervalMs;
      return;
    }
    this.burstLeft = this.burstSize;
    this.burstMs = this.between(GRUNT.burstPauseMinMs, GRUNT.burstPauseMaxMs) * this.threat.interval;
    if (skills.cover && !moving && this.covered()) this.takeCover(self);
  }

  /** 自分が隠れている間に、代わりに撃つ仲間がいるか。全員が隠れると、相手が休めてしまう */
  private covered(): boolean {
    return this.squad.brains.some((b) => b !== this && b instanceof GruntBrain && b.engaging && !b.cover);
  }

  /** 近くに、相手から見えない床があれば隠れに行く */
  private takeCover(self: Point): void {
    const from = this.lastKnown;
    const spots = this.openTiles(self, GRUNT.coverTiles, (p) => !this.map.hasLineOfSight(from.x, from.y, p.x, p.y));
    if (spots.length === 0) return;
    const far = (p: Point) => Math.hypot(p.x - self.x, p.y - self.y);
    this.cover = spots.reduce((a, b) => (far(b) < far(a) ? b : a));
    this.coverLeftMs = Math.min(GRUNT.coverMs, this.burstMs);
    this.dropPath();
  }

  private hide(dtMs: number, self: Point, visible: boolean, cover: Point): void {
    this.coverLeftMs -= dtMs;
    const moving = this.moveTo(dtMs, self, cover, this.pace(GRUNT.coverSpeed), false);
    this.turnTo(this.angleTo(self, this.lastKnown), dtMs);
    // 時間が来たか、回り込まれて丸見えなら、出て撃ち合う
    if (this.coverLeftMs > 0 && (moving || !visible)) return;
    this.leaveCover();
  }

  private leaveCover(): void {
    this.cover = null;
    this.unseenMs = 0;
    this.burstMs = Math.max(this.burstMs, GRUNT.peekMs * this.threat.interval);
    this.dropPath();
  }

  /** 小隊のうち1体(挟み撃ちを覚えたら2体で両側から)が、仲間と違う方向へ回り込む。回り込みの移動中なら true */
  private stepFlank(dtMs: number, self: Point, visible: boolean, player: PlayerView): boolean {
    const { brains } = this.squad;
    const { flank, pincer } = this.threat.skills;
    if (!flank || this.flankedMs >= GRUNT.flankMaxMs) return false;
    const flankers = brains.filter((b) => b instanceof GruntBrain).slice(0, pincer ? 2 : 1);
    const order = flankers.indexOf(this);
    if (order < 0) return false;
    let mx = 0;
    let my = 0;
    for (const b of brains) {
      if (flankers.includes(b as GruntBrain) || b.state !== 'combat') continue;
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
      this.flankGoal = this.pickFlank(self, pincer ? (order === 0 ? 1 : -1) : off >= 0 ? 1 : -1, player);
      this.dropPath();
    }
    return this.flankGoal !== null && this.moveTo(dtMs, self, this.flankGoal, this.pace(GRUNT.flankSpeed), !visible);
  }

  /** 相手との距離を保ったまま、周りを side の向きへ少し進んだ場所。相手の目の前を横切らないように円を描く */
  private pickFlank(self: Point, side: 1 | -1, player: PlayerView): Point | null {
    const { x, y } = this.lastKnown;
    const ts = this.map.tileSize;
    const dist = Math.hypot(self.x - x, self.y - y);
    const now = this.angleTo(this.lastKnown, self);
    for (const r of [Math.max(GRUNT.flankNear, Math.min(GRUNT.flankFar, dist)), GRUNT.flankFar, GRUNT.flankNear]) {
      const a = now + side * GRUNT.flankStep * DEG;
      const d = Math.min(r, this.screenReach(player, a));
      const p = { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d };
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

  protected combat(dtMs: number, self: Point, visible: boolean, player: PlayerView): void {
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
        this.intent.vx = Math.cos(this.facing) * this.pace(RUSHER.lungeSpeed);
        this.intent.vy = Math.sin(this.facing) * this.pace(RUSHER.lungeSpeed);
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
    // 逃げる先を読む。向かってくる相手や、近い相手には、ほとんどずれない
    const lead = this.threat.skills.intercept ? Math.min(RUSHER.interceptMs / 1000, dist / this.pace(this.def.combatSpeed)) : 0;
    const ahead = this.ahead(lead);
    let heading = Math.atan2(dy + ahead.y, dx + ahead.x);
    if (this.threat.skills.weave && dist > RUSHER.weaveUntil) {
      this.weaveMs += dtMs;
      heading += Math.sin((this.weaveMs / RUSHER.weaveMs) * Math.PI * 2) * RUSHER.weaveAngle * DEG;
    }
    // 画面の外からいきなり飛び出さないよう、映るまでは全力で走らない
    const speed = this.shown ? this.pace(this.def.combatSpeed) * (this.sensesChance(player) ? RUSHER.pressSpeedMul : 1) : this.pace(this.def.searchSpeed);
    this.intent.vx = Math.cos(heading) * speed;
    this.intent.vy = Math.sin(heading) * speed;
    if (this.stepDodge(dtMs, self, player, dist, RUSHER.dodgeSpeed)) {
      this.intent.vx += Math.cos(this.dodgeAngle) * RUSHER.dodgeSpeed;
      this.intent.vy += Math.sin(this.dodgeAngle) * RUSHER.dodgeSpeed;
    }
  }
}

/** マークスマン: その場で予告線を出し、狙いを固定してから撃つ。覚えると、撃つたびに持ち場の周りで場所を変える */
class MarksmanBrain extends EnemyBrain {
  private aimMs = 0;
  private cooldownMs = 0;
  /** 次に撃つ場所。移っている間だけ値が入る */
  private nextSpot: Point | null = null;
  /** 今回は動く先を狙う */
  private leading = false;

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
      const aimMs = MARKSMAN.aimMs * this.threat.aim;
      laser.progress = Math.min(1, this.aimMs / aimMs);
      laser.locked = this.aimMs >= aimMs - MARKSMAN.lockMs;
      if (!laser.locked) {
        if (this.unseenMs > MARKSMAN.holdUnseenMs) {
          this.laser = null;
          return;
        }
        // 撃つのは狙いを固定した後なので、その間に動く分も見越す
        const flight = MARKSMAN.lockMs / 1000 + dist / (MARKSMAN.bulletSpeed * this.threat.bulletSpeed);
        const lead = this.leading ? MARKSMAN.predict * flight : 0;
        const ahead = this.ahead(lead);
        const ax = dx + ahead.x;
        const ay = dy + ahead.y;
        laser.angle = Math.atan2(ay, ax);
        laser.range = Math.hypot(ax, ay) || 1;
        this.facing = laser.angle;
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
      const moving = this.moveTo(dtMs, self, this.nextSpot, this.pace(MARKSMAN.relocateSpeed), !visible);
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
      this.intent.vx = (-dx / dist) * this.pace(this.def.combatSpeed);
      this.intent.vy = (-dy / dist) * this.pace(this.def.combatSpeed);
    }
    if (this.cooldownMs <= 0 && dist <= MARKSMAN.range) {
      this.aimMs = 0;
      this.leading = this.threat.skills.predict && this.rng() < MARKSMAN.predictChance;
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
