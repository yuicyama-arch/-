import { WALL_BODY } from '../config/balance';
import type { MapData } from '../world/MapData';

export interface Point {
  x: number;
  y: number;
}

// 直進を先に調べ、同じ歩数なら斜めよりまっすぐな経路を選ぶ
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** 1マス幅の通路の真ん中を通る時の、体の中心の高さ。足元の分だけ、マスの中心より上になる */
const LANE_Y = (WALL_BODY.up - WALL_BODY.down) / 2;

/**
 * 敵の移動用の経路探索(タイル単位の幅優先探索)。
 */
export class NavGrid {
  private readonly cameFrom: Int32Array;
  private readonly queue: Int32Array;

  constructor(private readonly map: MapData) {
    const n = map.width * map.height;
    this.cameFrom = new Int32Array(n);
    this.queue = new Int32Array(n);
  }

  /** from から to までの経由点(from のタイルは含まない)。行けなければ空配列 */
  findPath(from: Point, to: Point): Point[] {
    const { width: w, tileSize: ts } = this.map;
    const sx = Math.floor(from.x / ts);
    const sy = Math.floor(from.y / ts);
    const gx = Math.floor(to.x / ts);
    const gy = Math.floor(to.y / ts);
    if (this.map.isWall(sx, sy) || this.map.isWall(gx, gy)) return [];

    const start = sy * w + sx;
    const goal = gy * w + gx;
    if (start === goal) {
      const p = { x: to.x, y: to.y };
      this.map.pushOutOfWalls(p);
      return [p];
    }

    this.cameFrom.fill(-1);
    this.cameFrom[start] = start;
    let head = 0;
    let tail = 0;
    this.queue[tail++] = start;
    while (head < tail && this.cameFrom[goal] < 0) {
      const cur = this.queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      for (const [dx, dy] of DIRS) {
        if (this.map.isWall(cx + dx, cy + dy)) continue;
        // 斜めは壁の角を削らない時だけ
        if (dx !== 0 && dy !== 0 && (this.map.isWall(cx + dx, cy) || this.map.isWall(cx, cy + dy))) continue;
        const next = (cy + dy) * w + cx + dx;
        if (this.cameFrom[next] >= 0) continue;
        this.cameFrom[next] = cur;
        this.queue[tail++] = next;
      }
    }
    if (this.cameFrom[goal] < 0) return [];

    const path: Point[] = [];
    for (let cur = goal; cur !== start; cur = this.cameFrom[cur]) {
      const tx = cur % w;
      const p = this.map.tileCenter({ tx, ty: (cur - tx) / w });
      p.y += LANE_Y;
      path.push(p);
    }
    return path.reverse();
  }
}
