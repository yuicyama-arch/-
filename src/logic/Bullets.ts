import type { MapData } from '../world/MapData';

export type Team = 'player' | 'enemy';

export interface Bullet {
  active: boolean;
  team: Team;
  x: number;
  y: number;
  /** 正規化済みの進行方向 */
  dx: number;
  dy: number;
  speed: number;
  radius: number;
  damage: number;
  range: number;
  travelled: number;
  /** 敵を貫通する */
  pierces: boolean;
  /** 貫通済みの相手。同じ相手に二度当てないために持つ */
  pierced: BulletTarget[];
  /** 同じ1発から出た弾に共通の番号。散弾のダメージ表示をまとめるのに使う */
  volley: number;
  /** 描画用: 銃口までの距離と、弾道の尾の長さ(px) */
  barrel: number;
  tail: number;
}

/** 弾が当たる相手 */
export interface BulletTarget {
  readonly team: Team;
  readonly x: number;
  readonly y: number;
  readonly hitRadius: number;
  readonly alive: boolean;
}

export interface BulletHandlers<T extends BulletTarget> {
  onWall(b: Bullet, x: number, y: number): void;
  onHit(b: Bullet, target: T, x: number, y: number): void;
}

/**
 * 弾の移動と命中判定。1フレームの移動を線分として調べるので、速い弾でもすり抜けない。
 */
export class BulletSystem<T extends BulletTarget> {
  /** 使い回すため、active が false のものも含む */
  readonly bullets: Bullet[] = [];

  constructor(
    private readonly map: MapData,
    private readonly handlers: BulletHandlers<T>,
  ) {}

  spawn(init: Omit<Bullet, 'active' | 'travelled' | 'pierced'>): void {
    const free = this.bullets.find((b) => !b.active);
    if (free) Object.assign(free, init, { active: true, travelled: 0, pierced: [] });
    else this.bullets.push({ ...init, active: true, travelled: 0, pierced: [] });
  }

  step(dtMs: number, targets: readonly T[]): void {
    for (const b of this.bullets) {
      if (b.active) this.stepOne(b, dtMs, targets);
    }
  }

  private stepOne(b: Bullet, dtMs: number, targets: readonly T[]): void {
    const dist = Math.min((b.speed * dtMs) / 1000, b.range - b.travelled);
    const wall = this.map.raycastWall(b.x, b.y, b.dx, b.dy, dist);
    let left = wall.hit ? Math.hypot(wall.x - b.x, wall.y - b.y) : dist;

    // 貫通する弾は、このフレームの移動が終わるまで手前から順に当てていく
    for (;;) {
      const hit = this.nearestHit(b, left, targets);
      if (!hit) break;
      advance(b, hit.distance);
      left -= hit.distance;
      if (b.pierces) b.pierced.push(hit.target);
      else b.active = false;
      this.handlers.onHit(b, hit.target, b.x, b.y);
      if (!b.active) return;
    }

    advance(b, left);
    if (wall.hit) {
      b.active = false;
      this.handlers.onWall(b, b.x, b.y);
    } else if (b.travelled >= b.range) {
      b.active = false;
    }
  }

  private nearestHit(b: Bullet, maxDist: number, targets: readonly T[]): { target: T; distance: number } | null {
    let target: T | null = null;
    let distance = maxDist;
    for (const t of targets) {
      if (!t.alive || t.team === b.team || b.pierced.includes(t)) continue;
      const d = rayCircle(b, t.x, t.y, t.hitRadius + b.radius);
      if (d !== null && d <= distance) {
        distance = d;
        target = t;
      }
    }
    return target && { target, distance };
  }
}

function advance(b: Bullet, distance: number): void {
  b.x += b.dx * distance;
  b.y += b.dy * distance;
  b.travelled += distance;
}

/** レイが円に入るまでの距離。当たらなければ null、最初から円の中なら 0 */
function rayCircle(ray: Pick<Bullet, 'x' | 'y' | 'dx' | 'dy'>, cx: number, cy: number, r: number): number | null {
  const ox = cx - ray.x;
  const oy = cy - ray.y;
  const c = ox * ox + oy * oy - r * r;
  if (c <= 0) return 0;
  const along = ox * ray.dx + oy * ray.dy;
  if (along <= 0) return null;
  const disc = along * along - c;
  return disc < 0 ? null : along - Math.sqrt(disc);
}
