import Phaser from 'phaser';
import { FEEL, GRUNT } from '../config/balance';
import type { BulletTarget } from '../logic/Bullets';
import { GruntBrain, type GruntIntent, type PlayerView } from '../logic/GruntBrain';
import type { NavGrid } from '../logic/NavGrid';
import type { MapData } from '../world/MapData';
import { TEX } from '../world/Textures';

/**
 * グラント。判断は GruntBrain に任せ、ここでは物理と見た目だけを扱う。
 */
export class Grunt extends Phaser.Physics.Arcade.Sprite implements BulletTarget {
  declare body: Phaser.Physics.Arcade.Body;

  readonly team = 'enemy';
  readonly hitRadius = GRUNT.radius;
  readonly brain: GruntBrain;
  hp: number = GRUNT.hp;

  private pushX = 0;
  private pushY = 0;
  private flashMs = 0;

  constructor(
    scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
    x: number,
    y: number,
    /** 所属する小隊の番号。発見を伝え合う単位 */
    readonly squad: number,
    map: MapData,
    nav: NavGrid,
  ) {
    super(scene, x, y, TEX.grunt);
    layer.add(this);
    scene.physics.add.existing(this);
    const r = GRUNT.radius;
    this.body.setCircle(r, this.width / 2 - r, this.height / 2 - r);
    this.setDepth(8);
    this.brain = new GruntBrain({ x, y }, map, nav, Math.random);
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  step(dtMs: number, player: PlayerView): GruntIntent {
    const intent = this.brain.step(dtMs, this, player);
    this.body.setVelocity(intent.vx + this.pushX, intent.vy + this.pushY);
    this.setRotation(this.brain.facing);

    const decay = Math.exp((-GRUNT.hitPushDecay * dtMs) / 1000);
    this.pushX *= decay;
    this.pushY *= decay;
    if (this.flashMs > 0) {
      this.flashMs -= dtMs;
      if (this.flashMs <= 0) this.clearTint();
    }
    return intent;
  }

  /** dx, dy は弾の進行方向(正規化済み) */
  takeDamage(amount: number, dx: number, dy: number): void {
    this.hp = Math.max(0, this.hp - amount);
    this.pushX = dx * GRUNT.hitPush;
    this.pushY = dy * GRUNT.hitPush;
    this.flashMs = FEEL.hitFlashMs;
    this.setTintFill(0xffffff);
  }

  /** 撃たれた方向へ吹き飛んで消える */
  die(dx: number, dy: number): void {
    this.body.stop();
    this.body.enable = false;
    this.setDepth(7).setTint(0x9a6a64);
    this.scene.tweens.add({
      targets: this,
      delay: FEEL.hitStopKillMs,
      x: this.x + dx * FEEL.corpseDistance,
      y: this.y + dy * FEEL.corpseDistance,
      angle: this.angle + (Math.random() < 0.5 ? -1 : 1) * FEEL.corpseSpin,
      alpha: 0,
      scale: 0.7,
      duration: FEEL.corpseMs,
      ease: 'Cubic.easeOut',
      onComplete: () => this.destroy(),
    });
  }
}
