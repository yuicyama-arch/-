import Phaser from 'phaser';
import { FEEL } from '../config/balance';
import type { Bullet } from '../logic/Bullets';
import { resolution } from '../ui/view';
import { KILL_FX_TEX_SIZE, TEX } from '../world/Textures';
import type { HitZone } from '../logic/HitShapes';

const TINT = {
  hit: 0xffffff,
  head: 0xffd84a,
  kill: 0xff4b3a,
  killFlash: 0xfff0c8,
  killRing: 0xffb04a,
  wall: [0xfff0c0, 0xffc060, 0xff8a2a],
  blood: [0xffd0a0, 0xff7a4a, 0xe2473a],
  playerTracer: 0xffd890,
  playerTracerGlow: 0xff9a30,
  enemyTracer: 0xff5a40,
  enemyTracerGlow: 0xff2a10,
} as const;

/** 当たった部位を見分けられるよう、頭は大きく黄色、手足は小さく灰色で出す */
const DAMAGE_TEXT: Record<HitZone, { color: string; scale: number }> = {
  head: { color: '#ffd84a', scale: 1.35 },
  body: { color: '#ffffff', scale: 1 },
  limb: { color: '#aeb8c6', scale: 0.8 },
};

export interface ShotLook {
  /** 銃口までの距離(px) */
  barrel: number;
  /** 発砲炎の大きさ */
  flash: number;
  casing: boolean;
}

/** 1発の射撃が1体に与えたダメージの表示 */
interface VolleyPop {
  volley: number;
  damage: number;
  text: Phaser.GameObjects.Text;
}

/** 使い回す Image の輪。上限に達したら古いものから再利用する */
class ImageRing {
  private readonly items: Phaser.GameObjects.Image[] = [];
  private next = 0;

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Layer, texture: string, size: number, depth: number, bright = false) {
    for (let i = 0; i < size; i++) {
      const img = scene.add.image(0, 0, texture).setDepth(depth).setVisible(false);
      // 光は、下の絵を明るくする重ね方にする
      if (bright) img.setBlendMode(Phaser.BlendModes.ADD);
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
  private readonly glows: ImageRing;
  private readonly smokes: ImageRing;
  private readonly hitMarkers: ImageRing;
  private readonly killMarkers: ImageRing;
  private readonly killFlashes: ImageRing;
  private readonly killRings: ImageRing;
  private readonly texts: Phaser.GameObjects.Text[] = [];
  private nextText = 0;
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly blood: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly casings: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly slashes: ImageRing;
  private readonly ring: Phaser.GameObjects.Arc;
  private readonly volleys = new WeakMap<object, VolleyPop>();

  constructor(
    private readonly scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
  ) {
    this.holes = new ImageRing(scene, layer, TEX.hole, FEEL.bulletHoleMax, 2);
    this.muzzles = new ImageRing(scene, layer, TEX.muzzle, 8, 12, true);
    this.glows = new ImageRing(scene, layer, TEX.glow, 10, 1.5, true);
    this.smokes = new ImageRing(scene, layer, TEX.smoke, 14, 11.5);
    this.slashes = new ImageRing(scene, layer, TEX.slash, 4, 12);
    this.hitMarkers = new ImageRing(scene, layer, TEX.hitMarker, 8, 20);
    this.killMarkers = new ImageRing(scene, layer, TEX.killMarker, 4, 21);
    this.killFlashes = new ImageRing(scene, layer, TEX.killFlash, 4, 13, true);
    this.killRings = new ImageRing(scene, layer, TEX.killRing, 4, 13);
    this.tracers = scene.add.graphics().setDepth(11);
    layer.add(this.tracers);
    this.ring = scene.add.circle(0, 0, 1).setStrokeStyle(5, 0xffb04a).setFillStyle().setDepth(3).setVisible(false);
    layer.add(this.ring);

    for (let i = 0; i < 20; i++) {
      const t = scene.add
        .text(0, 0, '', {
          resolution: resolution(),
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

    const burst = (tint: readonly number[], speed: number, lifespan: number) => {
      const e = scene.add
        .particles(0, 0, TEX.spark, {
          emitting: false,
          lifespan: { min: lifespan * 0.5, max: lifespan },
          speed: { min: speed * 0.3, max: speed },
          scale: { start: 1, end: 0.2 },
          alpha: { start: 1, end: 0, ease: 'Cubic.easeIn' },
          // 飛ぶ向きに沿った筋にする
          rotate: { onEmit: (p) => (p ? Phaser.Math.RadToDeg(Math.atan2(p.velocityY, p.velocityX)) : 0) },
          tint: [...tint],
          blendMode: Phaser.BlendModes.ADD,
          maxAliveParticles: 90,
        })
        .setDepth(12);
      layer.add(e);
      return e;
    };
    this.sparks = burst(TINT.wall, 420, 280);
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

  /** 発砲炎と薬莢 */
  shot(x: number, y: number, angle: number, look: ShotLook): void {
    const mx = x + Math.cos(angle) * look.barrel;
    const my = y + Math.sin(angle) * look.barrel;
    const flash = this.muzzles.take(this.scene, mx, my).setOrigin(0.04, 0.5).setRotation(angle).setFlipY(Math.random() < 0.5);
    // 毎回少し形を変えて、連射が同じ絵の繰り返しに見えないようにする
    flash.setScale(look.flash * Phaser.Math.FloatBetween(0.8, 1.2), look.flash * Phaser.Math.FloatBetween(0.7, 1.15));
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      duration: FEEL.muzzleFlashMs,
      ease: 'Quad.easeIn',
      onComplete: () => flash.setVisible(false),
    });

    this.light(mx, my, FEEL.muzzleGlow * look.flash, FEEL.muzzleGlowAlpha, FEEL.muzzleFlashMs * 1.6);
    this.smoke(mx + Math.cos(angle) * 10, my + Math.sin(angle) * 10, Math.cos(angle) * 16, Math.sin(angle) * 16, FEEL.muzzleSmoke, 0.45);

    if (look.casing) {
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
    this.spray(this.sparks, x, y, Math.atan2(-dy, -dx), 70, FEEL.wallSparks);
    this.light(x, y, FEEL.hitGlow, 0.9, 90);
    this.smoke(x, y, -dx * 14, -dy * 14 - 8, FEEL.hitSmoke, 0.6);
  }

  enemyHit(target: object, volley: number, x: number, y: number, dx: number, dy: number, damage: number, zone: HitZone): void {
    this.spray(this.blood, x, y, Math.atan2(dy, dx), 35, FEEL.bloodSparks);
    this.marker(this.hitMarkers, x, y, zone === 'head' ? TINT.head : TINT.hit, FEEL.hitMarkerMs);
    const { color, scale } = DAMAGE_TEXT[zone];
    this.damageText(target, volley, x, y, damage, color, scale);
  }

  enemyKilled(target: object, volley: number, x: number, y: number, dx: number, dy: number, damage: number, headshot: boolean): void {
    this.spray(this.blood, x, y, Math.atan2(dy, dx), 60, FEEL.killSparks);
    this.marker(this.hitMarkers, x, y, TINT.kill, FEEL.killMarkerMs);
    this.damageText(target, volley, x, y, damage, headshot ? DAMAGE_TEXT.head.color : '#ff6a55', headshot ? 1.6 : 1.35);

    this.expand(this.killFlashes, x, y, TINT.killFlash, FEEL.killFlashSize, FEEL.killFlashMs);
    this.expand(this.killRings, x, y, TINT.killRing, FEEL.killRingSize, FEEL.killRingMs);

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

  /** 近接攻撃の振り */
  slash(x: number, y: number, angle: number): void {
    const s = this.slashes.take(this.scene, x + Math.cos(angle) * 12, y + Math.sin(angle) * 12).setRotation(angle);
    this.scene.tweens.add({ targets: s, alpha: 0, scale: 1.3, duration: FEEL.slashMs, ease: 'Quad.easeOut', onComplete: () => s.setVisible(false) });
  }

  /** 銃声が届いた範囲を示す輪 */
  ping(x: number, y: number, radius: number): void {
    const { ring } = this;
    this.scene.tweens.killTweensOf(ring);
    ring.setPosition(x, y).setVisible(true).setRadius(radius).setScale(0.1).setAlpha(0.8);
    this.scene.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: FEEL.pingMs, ease: 'Quad.easeOut', onComplete: () => ring.setVisible(false) });
  }

  /** 敵に発見された合図 */
  spotted(x: number, y: number): void {
    this.popText(x, y - FEEL.overhead - 8, '!', '#ffd84a', 1.3, 700);
  }

  /** 物資を拾った時の「+12」 */
  collected(x: number, y: number, label: string, color: string): void {
    this.popText(x + Phaser.Math.Between(-14, 14), y - FEEL.overhead, label, color, 0.85, 700);
  }

  /** 増援が現れる場所の印 */
  arrival(x: number, y: number): void {
    this.spray(this.blood, x, y, 0, 180, FEEL.killSparks);
    this.popText(x, y - FEEL.overhead - 8, '!', '#ff6a55', 1.4, 900);
  }

  drawBullets(bullets: readonly Bullet[]): void {
    const g = this.tracers;
    g.clear();
    for (const b of bullets) {
      if (!b.active) continue;
      const mine = b.team === 'player';
      // 銃口より手前には描かない
      const tail = Math.min(b.tail, b.travelled - b.barrel);
      if (tail <= 0) continue;
      const x0 = b.x - b.dx * tail;
      const y0 = b.y - b.dy * tail;
      if (mine) {
        streak(g, x0, y0, b, 4, TINT.playerTracerGlow, 0.45);
        streak(g, x0, y0, b, 1.7, TINT.playerTracer, 1);
      } else {
        streak(g, x0, y0, b, 5.5, TINT.enemyTracerGlow, 0.5);
        streak(g, x0, y0, b, 3, TINT.enemyTracer, 1);
        g.fillStyle(0xffffff).fillCircle(b.x, b.y, 2.6);
      }
    }
  }

  /** その場を一瞬照らす光 */
  private light(x: number, y: number, size: number, alpha: number, ms: number): void {
    const glow = this.glows.take(this.scene, x, y);
    glow.setAlpha(alpha).setScale(size / glow.width);
    this.scene.tweens.add({ targets: glow, alpha: 0, duration: ms, ease: 'Quad.easeIn', onComplete: () => glow.setVisible(false) });
  }

  /** dx, dy だけ流れながら広がって消える煙 */
  private smoke(x: number, y: number, dx: number, dy: number, alpha: number, scale: number): void {
    const puff = this.smokes.take(this.scene, x, y);
    puff.setAlpha(alpha).setScale(scale * 0.4).setRotation(Math.random() * Math.PI * 2);
    this.scene.tweens.add({ targets: puff, x: x + dx, y: y + dy, scale, alpha: 0, duration: FEEL.smokeMs, ease: 'Quad.easeOut', onComplete: () => puff.setVisible(false) });
  }

  private spray(e: Phaser.GameObjects.Particles.ParticleEmitter, x: number, y: number, angle: number, halfDeg: number, count: number): void {
    const deg = Phaser.Math.RadToDeg(angle);
    e.setEmitterAngle({ min: deg - halfDeg, max: deg + halfDeg });
    e.emitParticleAt(x, y, count);
  }

  /** その場で広がりながら消える */
  private expand(ring: ImageRing, x: number, y: number, tint: number, size: number, ms: number): void {
    const scale = size / KILL_FX_TEX_SIZE;
    const m = ring.take(this.scene, x, y).setTint(tint).setScale(scale * 0.35);
    this.scene.tweens.add({ targets: m, scale, alpha: 0, duration: ms, ease: 'Quad.easeOut', onComplete: () => m.setVisible(false) });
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

  /** 同じ1発(散弾)のダメージは、1つの数字に足し込む */
  private damageText(target: object, volley: number, x: number, y: number, damage: number, color: string, scale: number): void {
    const prev = this.volleys.get(target);
    const same = prev?.volley === volley ? prev : null;
    const total = damage + (same?.damage ?? 0);
    // 連射しても重ならないよう左右に散らす
    const ox = Phaser.Math.Between(-16, 16);
    const text = same?.text ?? this.takeText();
    // 強化で端数が出るので、丸めるのは表示だけにする
    this.pop(text, x + ox, y - 14, String(Math.round(total)), color, scale, FEEL.damageTextMs);
    this.volleys.set(target, { volley, damage: total, text });
  }

  private popText(x: number, y: number, text: string, color: string, scale: number, ms: number): void {
    this.pop(this.takeText(), x, y, text, color, scale, ms);
  }

  private takeText(): Phaser.GameObjects.Text {
    const t = this.texts[this.nextText];
    this.nextText = (this.nextText + 1) % this.texts.length;
    return t;
  }

  private pop(t: Phaser.GameObjects.Text, x: number, y: number, text: string, color: string, scale: number, ms: number): void {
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

/** (x0, y0) から弾の先へ向かって太くなる筋 */
function streak(g: Phaser.GameObjects.Graphics, x0: number, y0: number, b: Bullet, width: number, color: number, alpha: number): void {
  const nx = (-b.dy * width) / 2;
  const ny = (b.dx * width) / 2;
  g.fillStyle(color, alpha).fillTriangle(x0, y0, b.x + nx, b.y + ny, b.x - nx, b.y - ny);
}
