import Phaser from 'phaser';
import { ENEMIES, ENEMY_AI, FEEL, RIGS, type EnemyDef, type EnemyKind } from '../config/balance';
import type { BulletTarget } from '../logic/Bullets';
import { createBrain, type EnemyBrain, type EnemyIntent, type PlayerView, type SquadLink } from '../logic/EnemyBrain';
import type { Threat } from '../logic/Levels';
import type { NavGrid } from '../logic/NavGrid';
import type { MapData } from '../world/MapData';
import { TEX } from '../world/Textures';
import { Rig } from './Rig';

const ARM_TEX: Record<EnemyKind, string> = { grunt: TEX.gruntArm, rusher: TEX.rusherArm, marksman: TEX.marksmanArm };

/**
 * 敵。判断は EnemyBrain に任せ、ここでは物理と見た目だけを扱う。
 */
export class Enemy extends Phaser.Physics.Arcade.Sprite implements BulletTarget {
  declare body: Phaser.Physics.Arcade.Body;

  readonly team = 'enemy';
  readonly def: EnemyDef;
  readonly hitRadius: number;
  readonly brain: EnemyBrain;
  readonly rig: Rig;
  hp: number;

  private pushX = 0;
  private pushY = 0;
  private flashMs = 0;
  /** 棍棒を振り下ろした勢い(1 から 0 へ戻る) */
  private strike = 0;

  constructor(
    scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
    readonly kind: EnemyKind,
    x: number,
    y: number,
    /** 所属する小隊。発見を伝え合う単位 */
    readonly squad: SquadLink,
    private readonly map: MapData,
    nav: NavGrid,
    threat: Threat,
  ) {
    super(scene, x, y, TEX[kind]);
    this.def = ENEMIES[kind];
    this.hp = this.def.hp;
    this.hitRadius = this.def.radius;
    layer.add(this);
    scene.physics.add.existing(this);
    const r = this.def.radius;
    this.body.setCircle(r, this.width / 2 - r, this.height / 2 - r);
    const arm = scene.add.image(x, y, ARM_TEX[kind]);
    layer.add(arm);
    this.rig = new Rig(this, arm, RIGS[kind].shoulder, RIGS[kind].muzzle);
    this.brain = createBrain(kind, { x, y }, map, nav, Math.random, threat, squad);
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  step(dtMs: number, player: PlayerView): EnemyIntent {
    const intent = this.brain.step(dtMs, this, player);
    this.body.setVelocity(intent.vx + this.pushX, intent.vy + this.pushY);
    this.rig.walk(this.body.velocity.length(), dtMs);
    this.strike = intent.action === 'swing' || intent.action === 'melee' ? 1 : this.strike * Math.exp((-FEEL.clubDecay * dtMs) / 1000);
    // 殴る前に膨らんで予告する(弾の当たり判定は変わらない)
    this.setScale(1 + this.brain.windup * FEEL.windupSwell);

    const decay = Math.exp((-ENEMY_AI.hitPushDecay * dtMs) / 1000);
    this.pushX *= decay;
    this.pushY *= decay;
    if (this.flashMs > 0) {
      this.flashMs -= dtMs;
      if (this.flashMs <= 0) for (const p of this.rig.parts) p.clearTint();
    }
    return intent;
  }

  /** 物理の移動が反映された後に呼び、腕と銃を体に追従させる */
  syncRig(): void {
    const swing = this.kind === 'rusher' ? this.strike * FEEL.clubStrike - this.brain.windup * FEEL.clubRaise : 0;
    this.rig.pose(this.brain.facing, { swing: Phaser.Math.DegToRad(swing) });
    // 重なった時は、画面の下にいる方を手前に見せる
    const depth = 8 + this.y / 1e4;
    this.setDepth(depth);
    this.rig.parts[1].setDepth(depth + 1e-5);
  }

  /** dx, dy は弾の進行方向(正規化済み) */
  takeDamage(amount: number, dx: number, dy: number): void {
    this.hp = Math.max(0, this.hp - amount);
    this.pushX = dx * this.def.hitPush;
    this.pushY = dy * this.def.hitPush;
    this.flashMs = FEEL.hitFlashMs;
    for (const p of this.rig.parts) p.setTintFill(0xffffff);
  }

  /** 撃たれた方向へ吹き飛んで消える */
  die(dx: number, dy: number): void {
    this.squad.remove(this.brain);
    this.body.stop();
    this.body.enable = false;
    // 時間が止まっている間は白く光らせ、吹き飛び始めたら暗くする
    const { parts } = this.rig;
    for (const p of parts) p.setDepth(7).setTintFill(0xffffff);
    // 壁の中まで飛んでいかないよう、手前で止める
    const endScale = 0.7;
    const free = this.map.raycastWall(this.x, this.y, dx, dy, FEEL.corpseDistance + this.def.radius);
    const room = Math.hypot(free.x - this.x, free.y - this.y) - this.def.radius * endScale;
    const distance = Math.max(0, Math.min(FEEL.corpseDistance, room));
    this.scene.tweens.add({
      targets: parts,
      delay: FEEL.hitStopKillMs,
      onStart: () => parts.forEach((p) => p.setTint(0x9a6a64)),
      x: `+=${dx * distance}`,
      y: `+=${dy * distance}`,
      angle: `+=${(Math.random() < 0.5 ? -1 : 1) * FEEL.corpseSpin}`,
      alpha: 0,
      scale: endScale,
      duration: FEEL.corpseMs,
      ease: 'Cubic.easeOut',
      onComplete: () => parts.forEach((p) => p.destroy()),
    });
  }
}
