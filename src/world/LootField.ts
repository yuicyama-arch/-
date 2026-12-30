import Phaser from 'phaser';
import { CRATE, PICKUP, type LootSource } from '../config/balance';
import type { LootDrop, LootKind } from '../logic/Loot';
import type { MapData, TilePos } from './MapData';
import { TEX } from './Textures';

export interface Crate {
  readonly kind: Extract<LootSource, 'crate' | 'milcrate'>;
  readonly x: number;
  readonly y: number;
  /** 開き具合 0〜1 */
  progress: number;
  readonly image: Phaser.GameObjects.Image;
}

interface Pickup {
  readonly drop: LootDrop;
  readonly image: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  popMs: number;
  /** 一度吸い寄せ始めたら、離れても追いかける */
  pulled: boolean;
}

export interface LootHandlers {
  onOpen(crate: Crate): void;
  onCollect(drop: LootDrop, x: number, y: number): void;
}

const PICKUP_TEX: Record<LootKind, string> = { scrap: TEX.scrapGround, ammo: TEX.ammoGround, blueprint: TEX.blueprintGround };

/**
 * マップ上の箱と、落ちている物資。
 */
export class LootField {
  /** まだ開いていない箱 */
  crates: Crate[] = [];
  private pickups: Pickup[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Layer,
    private readonly map: MapData,
    spots: Record<Crate['kind'], readonly TilePos[]>,
    private readonly handlers: LootHandlers,
  ) {
    for (const kind of ['crate', 'milcrate'] as const) {
      for (const tile of spots[kind]) {
        const { x, y } = map.tileCenter(tile);
        const image = scene.add.image(x, y, TEX[kind]).setDepth(3);
        layer.add(image);
        this.crates.push({ kind, x, y, progress: 0, image });
      }
    }
  }

  /** 物資をその場にばらまく。壁の中には飛ばさない */
  scatter(x: number, y: number, drops: readonly LootDrop[]): void {
    const base = Math.random() * Math.PI * 2;
    drops.forEach((drop, i) => {
      const angle = base + (i / drops.length) * Math.PI * 2;
      const speed = PICKUP.popSpeed * Phaser.Math.FloatBetween(0.6, 1);
      const image = this.scene.add.image(x, y, PICKUP_TEX[drop.kind]).setDepth(5);
      this.layer.add(image);
      this.pickups.push({ drop, image, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, popMs: PICKUP.popMs, pulled: false });
    });
  }

  step(dtMs: number, px: number, py: number): void {
    this.stepCrates(dtMs, px, py);
    this.stepPickups(dtMs, px, py);
  }

  private stepCrates(dtMs: number, px: number, py: number): void {
    for (const c of [...this.crates]) {
      const near = Math.hypot(c.x - px, c.y - py) <= CRATE.openRadius;
      c.progress = near ? c.progress + dtMs / CRATE.openMs[c.kind] : 0;
      if (c.progress < 1) continue;
      this.crates = this.crates.filter((o) => o !== c);
      // 空き箱は暗くして残す
      c.image.setTint(0x55585e).setAlpha(0.6).setDepth(2);
      this.scene.tweens.add({ targets: c.image, scale: { from: 1.25, to: 1 }, duration: 160, ease: 'Back.easeOut' });
      this.handlers.onOpen(c);
    }
  }

  private stepPickups(dtMs: number, px: number, py: number): void {
    const dt = dtMs / 1000;
    this.pickups = this.pickups.filter((p) => {
      const { image } = p;
      if (p.popMs > 0) {
        p.popMs -= dtMs;
        const nx = image.x + p.vx * dt;
        const ny = image.y + p.vy * dt;
        if (!this.map.isOutside(nx, ny) && this.map.hasLineOfSight(image.x, image.y, nx, ny)) image.setPosition(nx, ny);
        return true;
      }
      const dx = px - image.x;
      const dy = py - image.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= PICKUP.collectRadius) {
        image.destroy();
        this.handlers.onCollect(p.drop, px, py);
        return false;
      }
      p.pulled ||= dist <= PICKUP.magnetRadius;
      if (p.pulled) {
        const move = Math.min(dist, PICKUP.magnetSpeed * dt);
        image.setPosition(image.x + (dx / dist) * move, image.y + (dy / dist) * move);
      }
      return true;
    });
  }
}
