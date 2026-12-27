import Phaser from 'phaser';
import { BULLET, FEEL } from '../config/balance';
import type { Bullet } from '../logic/Bullets';
import { TEX } from '../world/Textures';

const TINT = {
  hit: 0xffffff,
  kill: 0xff4b3a,
  wall: 0xd9c9a0,
  blood: 0xe2574a,
  playerTracer: 0xffe9a8,
  enemyTracer: 0xff6a55,
} as const;

/** 使い回す Image の輪。上限に達したら古いものから再利用する */
class ImageRing {
  private readonly items: Phaser.GameObjects.Image[] = [];
  private next = 0;

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Layer, texture: string, size: number, depth: number) {
    for (let i = 0; i < size; i++) {
      const img = scene.add.image(0, 0, texture).setDepth(depth).setVisible(false);
      layer.add(img);
      this.items.push(img);
    }
  }

  take(scene: Phaser.Scene, x: number, y: number): Phaser.GameObjects.Image {
    const img = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    scene.tweens.killTweensOf(img);
    return img.setPosition(x, y).setVisible(true).setAlpha(1).setScale(1).setRotation(0);
  }
}

/**
 * 射撃まわりの見た目(§5)。撃つたびにオブジェクトを作らないよう、すべて使い回す。
 */
export class CombatFx {
  private readonly tracers: Phaser.GameObjects.Graphics;
  private readonly holes: ImageRing;
  private readonly muzzles: ImageRing;
  private readonly hitMarkers: ImageRing;
  private readonly killMarkers: ImageRing;
  private readonly texts: Phaser.GameObjects.Text[] = [];
  private nextText = 0;
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly blood: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly casings: Phaser.GameObjects.Particles.ParticleEmitter;
  private shakePx = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
  ) {
    this.holes = new ImageRing(scene, layer, TEX.hole, FEEL.bulletHoleMax, 2);
    this.muzzles = new ImageRing(scene, layer, TEX.muzzle, 8, 12);
    this.hitMarkers = new ImageRing(scene, layer, TEX.hitMarker, 8, 20);
    this.killMarkers = new ImageRing(scene, layer, TEX.killMarker, 4, 21);
    this.tracers = scene.add.graphics().setDepth(11);
    layer.add(this.tracers);

    for (let i = 0; i < 20; i++) {
      const t = scene.add
        .text(0, 0, '', {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#14171c',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(22)
        .setVisible(false);
      layer.add(t);
      this.texts.push(t);
    }

    const burst = (tint: number, speed: number, lifespan: number) => {
      const e = scene.add
        .particles(0, 0, TEX.spark, {
          emitting: false,
          lifespan: { min: lifespan * 0.5, max: lifespan },
          speed: { min: speed * 0.3, max: speed },
          scale: { start: 0.9, end: 0 },
          rotate: { min: 0, max: 360 },
          tint,
          maxAliveParticles: 60,
        })
        .setDepth(12);
      layer.add(e);
      return e;
    };
    this.sparks = burst(TINT.wall, 260, 260);
    this.blood = burst(TINT.blood, 330, 380);

    this.casings = scene.add
      .particles(0, 0, TEX.casing, {
        emitting: false,
        lifespan: 420,
        speed: { min: 90, max: 170 },
        rotate: { start: 0, end: 540 },
        alpha: { start: 1, end: 0, ease: 'Cubic.easeIn' },
        maxAliveParticles: 30,
      })
      .setDepth(6);
    layer.add(this.casings);
  }

  /** 発砲炎と、自機なら薬莢 */
  shot(x: number, y: number, angle: number, isPlayer: boolean): void {
    const mx = x + Math.cos(angle) * BULLET.muzzleOffset;
    const my = y + Math.sin(angle) * BULLET.muzzleOffset;
    const flash = this.muzzles.take(this.scene, mx, my).setOrigin(0, 0.5).setRotation(angle);
    // 毎回少し形を変えて、連射が同じ絵の繰り返しに見えないようにする
    flash.setScale((isPlayer ? 1 : 0.75) * Phaser.Math.FloatBetween(0.8, 1.2), Phaser.Math.FloatBetween(0.7, 1.15));
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      duration: FEEL.muzzleFlashMs,
      ease: 'Quad.easeIn',
      onComplete: () => flash.setVisible(false),
    });

    if (isPlayer) {
      // 銃の右側へ排出
      const eject = Phaser.Math.RadToDeg(angle) + 100;
      this.casings.setEmitterAngle({ min: eject - 18, max: eject + 18 });
      this.casings.emitParticleAt(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, 1);
    }
  }

  wallHit(x: number, y: number, dx: number, dy: number): void {
    const hole = this.holes.take(this.scene, x + dx * 4, y + dy * 4).setScale(Phaser.Math.FloatBetween(0.7, 1.1));
    this.scene.tweens.add({
      targets: hole,
      alpha: 0,
      delay: FEEL.bulletHoleMs * 0.7,
      duration: FEEL.bulletHoleMs * 0.3,
      onComplete: () => hole.setVisible(false),
    });
    // 撃った側へ跳ね返る
    this.spray(this.sparks, x, y, Math.atan2(-dy, -dx), 55, FEEL.wallSparks);
  }

  enemyHit(x: number, y: number, dx: number, dy: number, damage: number): void {
    this.spray(this.blood, x, y, Math.atan2(dy, dx), 35, FEEL.bloodSparks);
    this.marker(this.hitMarkers, x, y, TINT.hit, FEEL.hitMarkerMs);
    this.damageText(x, y, damage, false);
  }

  enemyKilled(x: number, y: number, dx: number, dy: number, damage: number): void {
    this.spray(this.blood, x, y, Math.atan2(dy, dx), 60, FEEL.killSparks);
    this.marker(this.hitMarkers, x, y, TINT.kill, FEEL.killMarkerMs);
    this.damageText(x, y, damage, true);

    const skull = this.killMarkers.take(this.scene, x, y - 26).setScale(0.2);
    this.scene.tweens.chain({
      targets: skull,
      tweens: [
        { scale: 1.15, duration: 110, ease: 'Back.easeOut' },
        { y: y - 48, alpha: 0, delay: 260, duration: 260, ease: 'Quad.easeIn' },
      ],
      onComplete: () => skull.setVisible(false),
    });
  }

  playerHit(x: number, y: number, dx: number, dy: number): void {
    this.spray(this.blood, x, y, Math.atan2(dy, dx), 50, FEEL.bloodSparks);
  }

  /** 敵に発見された合図 */
  spotted(x: number, y: number): void {
    this.popText(x, y - 26, '!', '#ffd84a', 1.3, 700);
  }

  /** 物資を拾った時の「+12」 */
  collected(x: number, y: number, label: string, color: string): void {
    this.popText(x + Phaser.Math.Between(-14, 14), y - 24, label, color, 0.85, 700);
  }

  /** 増援が現れる場所の印 */
  arrival(x: number, y: number): void {
    this.spray(this.blood, x, y, 0, 180, FEEL.killSparks);
    this.popText(x, y - 26, '!', '#ff6a55', 1.4, 900);
  }

  shake(s: { px: number; ms: number }): void {
    const cam = this.scene.cameras.main;
    // 弱い揺れ(発砲)で強い揺れ(キル・被弾)を打ち消さない
    if (cam.shakeEffect.isRunning && s.px < this.shakePx) return;
    this.shakePx = s.px;
    cam.shake(s.ms, new Phaser.Math.Vector2(s.px / cam.width, s.px / cam.height), true);
  }

  drawBullets(bullets: readonly Bullet[]): void {
    const g = this.tracers;
    g.clear();
    for (const b of bullets) {
      if (!b.active) continue;
      const mine = b.team === 'player';
      // 銃口より手前には描かない
      const tail = Math.min(mine ? BULLET.playerTracer : BULLET.enemyTracer, b.travelled - BULLET.muzzleOffset);
      if (tail <= 0) continue;
      const x0 = b.x - b.dx * tail;
      const y0 = b.y - b.dy * tail;
      if (mine) {
        g.lineStyle(3, TINT.playerTracer, 0.95).lineBetween(x0, y0, b.x, b.y);
      } else {
        g.lineStyle(5, TINT.enemyTracer, 1).lineBetween(x0, y0, b.x, b.y);
        g.fillStyle(0xffffff).fillCircle(b.x, b.y, 3);
      }
    }
  }

  private spray(e: Phaser.GameObjects.Particles.ParticleEmitter, x: number, y: number, angle: number, halfDeg: number, count: number): void {
    const deg = Phaser.Math.RadToDeg(angle);
    e.setEmitterAngle({ min: deg - halfDeg, max: deg + halfDeg });
    e.emitParticleAt(x, y, count);
  }

  private marker(ring: ImageRing, x: number, y: number, tint: number, ms: number): void {
    const m = ring.take(this.scene, x, y).setTint(tint).setScale(1.35);
    this.scene.tweens.add({ targets: m, scale: 0.85, duration: ms * 0.35, ease: 'Quad.easeOut' });
    this.scene.tweens.add({
      targets: m,
      alpha: 0,
      delay: ms * 0.5,
      duration: ms * 0.5,
      onComplete: () => m.setVisible(false),
    });
  }

  private damageText(x: number, y: number, damage: number, kill: boolean): void {
    // 連射しても重ならないよう左右に散らす
    const ox = Phaser.Math.Between(-16, 16);
    this.popText(x + ox, y - 14, String(damage), kill ? '#ff6a55' : '#ffffff', kill ? 1.35 : 1, FEEL.damageTextMs);
  }

  private popText(x: number, y: number, text: string, color: string, scale: number, ms: number): void {
    const t = this.texts[this.nextText];
    this.nextText = (this.nextText + 1) % this.texts.length;
    this.scene.tweens.killTweensOf(t);
    // 文字の描き直しは重いので、変わった時だけ行う
    if (t.text !== text) t.setText(text);
    if (t.style.color !== color) t.setColor(color);
    t.setPosition(x, y).setVisible(true).setAlpha(1).setScale(scale * 1.5);
    this.scene.tweens.add({ targets: t, scale, duration: 90, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: t, y: y - FEEL.damageTextRise, duration: ms, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({
      targets: t,
      alpha: 0,
      delay: ms * 0.6,
      duration: ms * 0.4,
      onComplete: () => t.setVisible(false),
    });
  }
}
