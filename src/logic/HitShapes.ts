/** 当たり判定の部位。head は頭(ダメージが上がる)、limb は腕・手・脚・足(下がる) */
export type HitZone = 'head' | 'body' | 'limb';

/** 体の1部位。2点を結ぶ太さ r の線(2点が同じなら円)。座標はマップ上の px */
export interface HitShape {
  zone: HitZone;
  r: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Ray {
  x: number;
  y: number;
  /** 正規化済みの方向 */
  dx: number;
  dy: number;
}

/** レイが、grow だけ太らせた部位に入るまでの距離。当たらなければ null、最初から中なら 0 */
export function rayShape(ray: Ray, s: HitShape, grow: number): number | null {
  const r = s.r + grow;
  const a = rayCircle(ray, s.x0, s.y0, r);
  if (a === 0) return 0;
  const ex = s.x1 - s.x0;
  const ey = s.y1 - s.y0;
  const len = Math.hypot(ex, ey);
  if (len < 1e-6) return a;
  const b = rayCircle(ray, s.x1, s.y1, r);
  if (b === 0) return 0;
  let best = a === null ? b : b === null ? a : Math.min(a, b);

  // 両端の円の間。線に沿った向き(along)と、離れる向き(off)に分けて調べる
  const ux = ex / len;
  const uy = ey / len;
  const ox = ray.x - s.x0;
  const oy = ray.y - s.y0;
  const along = ox * ux + oy * uy;
  const off = oy * ux - ox * uy;
  if (Math.abs(off) <= r) return along >= 0 && along <= len ? 0 : best;
  const vOff = ray.dy * ux - ray.dx * uy;
  if (off * vOff >= 0) return best;
  const t = (Math.abs(off) - r) / Math.abs(vOff);
  const at = along + (ray.dx * ux + ray.dy * uy) * t;
  if (at >= 0 && at <= len && (best === null || t < best)) best = t;
  return best;
}

/** レイが円に入るまでの距離。当たらなければ null、最初から円の中なら 0 */
export function rayCircle(ray: Ray, cx: number, cy: number, r: number): number | null {
  const ox = cx - ray.x;
  const oy = cy - ray.y;
  const c = ox * ox + oy * oy - r * r;
  if (c <= 0) return 0;
  const along = ox * ray.dx + oy * ray.dy;
  if (along <= 0) return null;
  const disc = along * along - c;
  return disc < 0 ? null : along - Math.sqrt(disc);
}
