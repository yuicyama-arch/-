import Phaser from 'phaser';
import { FEEL, PLAYER, RIG, STEALTH, type WeaponDef } from '../config/balance';
import type { ControlState } from '../input/TouchControls';
import type { BulletTarget } from '../logic/Bullets';
import type { HitShape } from '../logic/HitShapes';
import { Weapon } from '../logic/Weapon';
import type { MapData } from '../world/MapData';
import { TEX } from '../world/Textures';
import type { Shadows } from './Shadows';
import { Rig, turnToward } from './Rig';

/** 動きと向きに使う入力 */
export type MoveAim = Pick<ControlState, 'moveX' | 'moveY' | 'moveMag' | 'aiming' | 'aimX' | 'aimY'>;

/**
 * プレイヤー。移動・向き・体力・茂みステルスを扱う。
 * 物理は Arcade の円ボディ。壁に対する体の形は MapData.pushOutOfWalls、弾に対する形は Rig が持つ。
 */
export class Player extends Phaser.Physics.Arcade.Sprite implements BulletTarget {
  declare body: Phaser.Physics.Arcade.Body;

  readonly team = 'player';
  readonly weapon: Weapon;

  /** 向き(ラジアン)。照準中は照準方向、それ以外は移動方向 */
  facing = 0;
  /** 絵の向き。狙っている時は facing と同じで、歩く向きへ変わる時だけなめらかに回る */
  shownFacing = 0;
  private aimed = false;
  /** 茂みの中にいる */
  inBush = false;
  hp: number = PLAYER.hp;

  readonly rig: Rig;
  private kick = 0;
  /** 最後に撃った・撃たれてからの時間 */
  private calmMs = 0;
  private revealMs = 0;
  private fadeTween?: Phaser.Tweens.Tween;

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Layer, shadows: Shadows, x: number, y: number, weapon: WeaponDef) {
    super(scene, x, y, TEX.shadow);
    this.weapon = new Weapon(weapon);
    layer.add(this);
    scene.physics.add.existing(this);

    const r = PLAYER.radius;
    this.body.setCircle(r, this.width / 2 - r, this.height / 2 - r);
    this.body.setCollideWorldBounds(true);
    this.rig = new Rig(layer, this, shadows, 'player', weapon.id);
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

  /** 敵から見えない状態か */
  get concealed(): boolean {
    return this.inBush && this.revealMs <= 0;
  }

  /** 入力を速度と向きに反映する。autoAim はタップ射撃で狙っている方向 */
  applyControls(c: MoveAim, autoAim: number | null): void {
    const speed = PLAYER.speed * this.weapon.def.moveSpeedMul * c.moveMag;
    this.body.setVelocity(c.moveX * speed, c.moveY * speed);

    this.aimed = c.aiming || autoAim !== null;
    if (c.aiming) {
      this.facing = Math.atan2(c.aimY, c.aimX);
    } else if (autoAim !== null) {
      this.facing = autoAim;
    } else if (c.moveMag > 0) {
      this.facing = Math.atan2(c.moveY, c.moveX);
    }
  }

  /** 時間経過による回復・反動の戻り・脚の動き */
  tick(dtMs: number): void {
    this.shownFacing = this.aimed ? this.facing : turnToward(this.shownFacing, this.facing, dtMs);
    this.rig.aim(this.aimed, dtMs);
    this.rig.walk(this.body.velocity.x, this.body.velocity.y, dtMs);
    this.calmMs += dtMs;
    this.revealMs -= dtMs;
    this.kick *= Math.exp((-FEEL.gunKickDecay * dtMs) / 1000);
    if (this.calmMs >= PLAYER.regenDelayMs) {
      this.hp = Math.min(PLAYER.hp, this.hp + (PLAYER.regenPerSec * dtMs) / 1000);
    }
  }

  onFired(): void {
    this.revealMs = STEALTH.revealOnFireMs;
    this.kick = this.weapon.def.kick;
  }

  takeDamage(amount: number): void {
    this.calmMs = 0;
    this.hp = Math.max(0, this.hp - amount);
  }

  die(): void {
    this.body.stop();
    this.body.enable = false;
    this.rig.hide();
  }

  /** 物理の移動が反映された後に呼び、体の絵と当たり判定を追従させる */
  syncRig(map: MapData, dtMs: number): void {
    this.rig.avoidWalls(this.shownFacing, dtMs, (a) => map.distanceToWall(this.x, this.y, a, FEEL.gunCheck));
    this.rig.pose(map, this.shownFacing, { kick: this.kick });
    this.rig.setDepth(RIG.depth + this.y * RIG.depthPerPx);
  }

  /** 茂み判定の結果を受け取り、透明度を切り替える */
  setInBush(inBush: boolean): void {
    if (inBush === this.inBush) return;
    this.inBush = inBush;
    this.fadeTween?.stop();
    this.fadeTween = this.scene.tweens.add({
      targets: this,
      alpha: inBush ? STEALTH.bushAlpha : 1,
      duration: STEALTH.bushFadeMs,
      ease: 'Quad.easeOut',
    });
  }
}
