import Phaser from 'phaser';
import { ENEMIES, ENEMY_AI, FEEL, RIG, type EnemyDef, type EnemyKind } from '../config/balance';
import type { BulletTarget } from '../logic/Bullets';
import { createBrain, type EnemyBrain, type EnemyIntent, type PlayerView, type SquadLink } from '../logic/EnemyBrain';
import type { HitShape } from '../logic/HitShapes';
import type { Threat } from '../logic/Levels';
import type { NavGrid } from '../logic/NavGrid';
import type { MapData } from '../world/MapData';
import { TEX } from '../world/Textures';
import type { Shadows } from './Shadows';
import { Rig, turnToward } from './Rig';

/**
 * 敵。判断は EnemyBrain に任せ、ここでは物理と見た目だけを扱う。
 */
export class Enemy extends Phaser.Physics.Arcade.Sprite implements BulletTarget {
  declare body: Phaser.Physics.Arcade.Body;

  readonly team = 'enemy';
  readonly def: EnemyDef;
  readonly brain: EnemyBrain;
  readonly rig: Rig;
  hp: number;

  private pushX = 0;
  private pushY = 0;
  private flashMs = 0;
  /** 絵の向き。急に振り向いた時も、なめらかに回って見せる */
  private shownFacing: number;
  /** 棍棒を振り下ろした勢い(1 から 0 へ戻る) */
  private strike = 0;

  constructor(
    scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
    shadows: Shadows,
    readonly kind: EnemyKind,
    x: number,
    y: number,
    /** 所属する小隊。発見を伝え合う単位 */
    readonly squad: SquadLink,
    private readonly map: MapData,
    nav: NavGrid,
    threat: Threat,
  ) {
    super(scene, x, y, TEX.shadow);
    this.def = ENEMIES[kind];
    this.hp = this.def.hp;
    layer.add(this);
    scene.physics.add.existing(this);
    const r = this.def.radius;
    this.body.setCircle(r, this.width / 2 - r, this.height / 2 - r);
    this.rig = new Rig(layer, this, shadows, kind);
    this.brain = createBrain(kind, { x, y }, map, nav, Math.random, threat, squad);
    this.shownFacing = this.brain.facing;
  }

  get hitShapes(): readonly HitShape[] {
    return this.rig.hitShapes;
  }

  get hitReach(): number {
    return this.rig.hitReach;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  step(dtMs: number, player: PlayerView): EnemyIntent {
    const intent = this.brain.step(dtMs, this, player);
    this.body.setVelocity(intent.vx + this.pushX, intent.vy + this.pushY);
    const { laser } = this.brain;
    if (laser) {
      // 予告線と銃身がずれて見えないよう、向き終えたら線にぴったり合わせる
      const aim = this.rig.aimAt(laser.angle, laser.range);
      const off = Math.abs(Phaser.Math.Angle.Wrap(aim - this.shownFacing));
      this.shownFacing = off < FEEL.laserSnap ? aim : turnToward(this.shownFacing, aim, dtMs);
    } else {
      this.shownFacing = turnToward(this.shownFacing, this.brain.facing, dtMs);
    }
    this.rig.aim(laser !== null || (this.kind === 'grunt' && this.brain.engaging), dtMs);
    // 撃たれて押された分は、脚の動きに含めない
    this.rig.walk(intent.vx, intent.vy, dtMs);
    this.strike = intent.action === 'swing' || intent.action === 'melee' ? 1 : this.strike * Math.exp((-FEEL.clubDecay * dtMs) / 1000);
    // 殴る前に膨らんで予告する(弾の当たり判定も、見た目に合わせて膨らむ)
    this.setScale(1 + this.brain.windup * FEEL.windupSwell);

    const decay = Math.exp((-ENEMY_AI.hitPushDecay * dtMs) / 1000);
    this.pushX *= decay;
    this.pushY *= decay;
    if (this.flashMs > 0) {
      this.flashMs -= dtMs;
      if (this.flashMs <= 0) this.rig.setFlash(false);
    }
    return intent;
  }

  /** 狙った点を銃身の線が通る向きへ銃を向け、その向きを返す */
  aimShot(angle: number, range: number): number {
    this.shownFacing = this.rig.aimAt(angle, range);
    return this.shownFacing;
  }

  /** 物理の移動が反映された後に呼び、体の絵を追従させる */
  syncRig(dtMs: number): void {
    this.rig.avoidWalls(this.shownFacing, dtMs, (a) => this.map.distanceToWall(this.x, this.y, a, FEEL.gunCheck));
    this.rig.pose(this.map, this.shownFacing, { windup: this.brain.windup, strike: this.strike });
    // 重なった時は、画面の下にいる方を手前に見せる
    this.rig.setDepth(RIG.depth + this.y * RIG.depthPerPx);
  }

  /** dx, dy は弾の進行方向(正規化済み) */
  takeDamage(amount: number, dx: number, dy: number): void {
    this.hp = Math.max(0, this.hp - amount);
    this.pushX = dx * this.def.hitPush;
    this.pushY = dy * this.def.hitPush;
    this.flashMs = FEEL.hitFlashMs;
    this.rig.setFlash(true);
  }

  /** 撃たれた方向へ吹き飛んで消える */
  die(dx: number, dy: number): void {
    this.squad.remove(this.brain);
    this.body.stop();
    this.body.enable = false;
    // 時間が止まっている間は白く光らせ、吹き飛び始めたら暗くする
    const { parts } = this.rig;
    this.rig.setDepth(7);
    this.rig.setFlash(false);
    for (const p of parts) p.setTintFill(0xffffff);
    const tumble = this.rig.freeze();
    const spin = Phaser.Math.DegToRad((Math.random() < 0.5 ? -1 : 1) * FEEL.corpseSpin);
    // 壁の中まで飛んでいかないよう、手前で止める
    const endScale = 0.7;
    const free = this.map.raycastWall(this.x, this.y, dx, dy, FEEL.corpseDistance + this.def.radius);
    const room = Math.hypot(free.x - this.x, free.y - this.y) - this.def.radius * endScale;
    const distance = Math.max(0, Math.min(FEEL.corpseDistance, room));
    this.scene.tweens.addCounter({
      delay: FEEL.hitStopKillMs,
      onStart: () => parts.forEach((p) => p.setTint(0x9a6a64)),
      onUpdate: (_tween, { value: t }) => tumble(dx * distance * t, dy * distance * t, spin * t, 1 + (endScale - 1) * t, 1 - t),
      duration: FEEL.corpseMs,
      ease: 'Cubic.easeOut',
      onComplete: () => this.rig.destroy(),
    });
  }
}
