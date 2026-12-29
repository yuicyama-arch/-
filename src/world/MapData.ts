import { FEEL, WALL_BODY, WORLD, type SpotArea } from '../config/balance';

export type TileKind = 'wall' | 'floor' | 'bush' | 'crate' | 'milcrate' | 'spawn';

export interface RawMap {
  version: number;
  name: string;
  width: number;
  height: number;
  legend: Record<string, TileKind>;
  /** 敵を置く候補地 */
  enemySpots: Record<SpotArea, TilePos[]>;
  tutorial: TutorialSpots;
  rows: string[];
}

/** チュートリアルで使う場所 */
export interface TutorialSpots {
  spawn: TilePos;
  crate: TilePos;
  enemy: TilePos;
  extract: TilePos;
}

export interface TilePos {
  tx: number;
  ty: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * JSON のマップ定義を読み、ゲームロジックが使いやすい形に変換する。
 * 描画(Phaser)には依存しない。
 */
export class MapData {
  readonly width: number;
  readonly height: number;
  readonly tileSize = WORLD.tileSize;
  readonly widthPx: number;
  readonly heightPx: number;

  /** タイル種別の 2D 配列 [ty][tx] */
  readonly tiles: TileKind[][];
  /** 以下は候補地。実際に使う場所は RaidSetup がランごとに選ぶ */
  readonly spawns: TilePos[] = [];
  readonly crateSpots: TilePos[] = [];
  readonly milcrateSpots: TilePos[] = [];
  readonly enemySpots: Record<SpotArea, readonly TilePos[]>;
  readonly tutorial: TutorialSpots;
  readonly bushes: TilePos[] = [];
  /** 脱出の扉。閉じている間は壁と同じで、openGate で通れるようになる */
  gate: readonly TilePos[] = [];
  /** 扉から外への向き(長さ1) */
  gateOut: { x: number; y: number } = { x: 0, y: 0 };
  /** 弾も人も通れない所 [ty][tx] */
  private readonly solid: boolean[][];
  /** 壁でも茂みでもない床 */
  readonly floors: TilePos[] = [];

  constructor(raw: RawMap) {
    this.width = raw.width;
    this.height = raw.height;
    this.widthPx = this.width * this.tileSize;
    this.heightPx = this.height * this.tileSize;
    this.enemySpots = raw.enemySpots;
    this.tutorial = raw.tutorial;

    this.tiles = raw.rows.map((row, ty) => {
      if (row.length !== raw.width) {
        throw new Error(`map row ${ty} has length ${row.length}, expected ${raw.width}`);
      }
      return [...row].map((ch, tx) => {
        const kind = raw.legend[ch];
        if (!kind) throw new Error(`unknown map char '${ch}' at ${tx},${ty}`);
        switch (kind) {
          case 'spawn':
            this.spawns.push({ tx, ty });
            return 'floor';
          case 'crate':
            this.crateSpots.push({ tx, ty });
            return 'floor';
          case 'milcrate':
            this.milcrateSpots.push({ tx, ty });
            return 'floor';
          case 'bush':
            this.bushes.push({ tx, ty });
            return 'bush';
          default:
            return kind;
        }
      });
    });
    this.solid = this.tiles.map((row) => row.map((kind) => kind === 'wall'));
    this.tiles.forEach((row, ty) => row.forEach((kind, tx) => kind === 'floor' && this.floors.push({ tx, ty })));
  }

  isWall(tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return true;
    return this.solid[ty][tx];
  }

  /** 外周の壁の一部を、閉じた扉に置き換える */
  setGate(gate: readonly TilePos[]): void {
    this.gate = gate;
    const [a, b] = gate;
    this.gateOut = a.ty === b.ty ? { x: 0, y: a.ty === 0 ? -1 : 1 } : { x: a.tx === 0 ? -1 : 1, y: 0 };
    for (const { tx, ty } of gate) this.tiles[ty][tx] = 'floor';
  }

  openGate(): void {
    for (const { tx, ty } of this.gate) this.solid[ty][tx] = false;
  }

  closeGate(): void {
    for (const { tx, ty } of this.gate) this.solid[ty][tx] = true;
  }

  /** マップの外。扉を抜けないと行けない */
  isOutside(x: number, y: number): boolean {
    return x < 0 || y < 0 || x >= this.widthPx || y >= this.heightPx;
  }

  /** 弾と視線を止める所。isWall と違い、マップの外は開けている */
  private blocksSight(tx: number, ty: number): boolean {
    return this.solid[ty]?.[tx] ?? false;
  }

  isGateAt(x: number, y: number): boolean {
    const tx = Math.floor(x / this.tileSize);
    const ty = Math.floor(y / this.tileSize);
    return this.gate.some((g) => g.tx === tx && g.ty === ty);
  }

  isBushAt(x: number, y: number): boolean {
    const tx = Math.floor(x / this.tileSize);
    const ty = Math.floor(y / this.tileSize);
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return false;
    return this.tiles[ty][tx] === 'bush';
  }

  tileCenter(p: TilePos): { x: number; y: number } {
    return {
      x: (p.tx + 0.5) * this.tileSize,
      y: (p.ty + 0.5) * this.tileSize,
    };
  }

  /**
   * 壁タイルを横方向に連結した矩形にまとめる(ミニマップを描く数を減らすため)。
   */
  wallRects(): Rect[] {
    const rects: Rect[] = [];
    const ts = this.tileSize;
    for (let ty = 0; ty < this.height; ty++) {
      let runStart = -1;
      for (let tx = 0; tx <= this.width; tx++) {
        const wall = tx < this.width && this.solid[ty][tx];
        if (wall && runStart < 0) runStart = tx;
        if (!wall && runStart >= 0) {
          rects.push({ x: runStart * ts, y: ty * ts, w: (tx - runStart) * ts, h: ts });
          runStart = -1;
        }
      }
    }
    return rects;
  }

  /**
   * 体(WALL_BODY の縦長の形)が壁と重ならない位置まで押し出す(p を書き換える)。重なっていたら true。
   * 角で2枚の壁に触れることがあるので、深く重なった壁から順に直す
   * mayLeave は、開いた扉からマップの外へ出てよいか(自機だけ)
   */
  pushOutOfWalls(p: { x: number; y: number }, mayLeave = false): boolean {
    const ts = this.tileSize;
    const { half: radius, up, down } = WALL_BODY;
    // 上下の端が丸い形。角に当たっても引っかからず、丸みに沿って滑る
    const above = up - radius;
    const below = down - radius;
    let moved = false;
    for (let pass = 0; pass < 4; pass++) {
      let depth = 0.01;
      let nx = 0;
      let ny = 0;
      for (let ty = Math.floor((p.y - up) / ts); ty <= Math.floor((p.y + down) / ts); ty++) {
        for (let tx = Math.floor((p.x - radius) / ts); tx <= Math.floor((p.x + radius) / ts); tx++) {
          if (!(mayLeave ? this.blocksSight(tx, ty) : this.isWall(tx, ty))) continue;
          const dx = p.x - Math.max(tx * ts, Math.min(p.x, (tx + 1) * ts));
          const dy = Math.max(0, p.y - above - (ty + 1) * ts) + Math.min(0, p.y + below - ty * ts);
          const dist = Math.hypot(dx, dy);
          if (dist > 0) {
            if (radius - dist > depth) {
              depth = radius - dist;
              nx = dx / dist;
              ny = dy / dist;
            }
            continue;
          }
          // 芯まで壁に入っている。壁でない側のうち、いちばん近い面から出す
          let exit = Infinity;
          for (const [sx, sy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            if (this.isWall(tx + sx, ty + sy)) continue;
            const toFace = sx !== 0 ? (sx > 0 ? (tx + 1) * ts - p.x : p.x - tx * ts) : sy > 0 ? (ty + 1) * ts - p.y + above : p.y + below - ty * ts;
            if (toFace >= exit) continue;
            exit = toFace;
            depth = radius + toFace;
            nx = sx;
            ny = sy;
          }
        }
      }
      if (nx === 0 && ny === 0) break;
      p.x += nx * depth;
      p.y += ny * depth;
      moved = true;
    }
    return moved;
  }

  /** from から (dx, dy) だけ歩いた時に着く所。壁に当たれば、そこで止まるか、壁に沿って滑る */
  walk(from: { x: number; y: number }, dx: number, dy: number): { x: number; y: number } {
    const p = { x: from.x, y: from.y };
    const steps = Math.ceil(Math.hypot(dx, dy) / WALL_BODY.half);
    for (let i = 0; i < steps; i++) {
      p.x += dx / steps;
      p.y += dy / steps;
      this.pushOutOfWalls(p);
    }
    return p;
  }

  /** (x, y) から angle の向きへ、壁の少し手前までの距離。銃や腕を伸ばせる長さ */
  distanceToWall(x: number, y: number, angle: number, maxDist: number): number {
    const hit = this.raycastWall(x, y, Math.cos(angle), Math.sin(angle), maxDist);
    return Math.hypot(hit.x - x, hit.y - y) - (hit.hit ? FEEL.gunGap : 0);
  }

  /** 2点の間に壁がないか */
  hasLineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) return true;
    return !this.raycastWall(x0, y0, dx / dist, dy / dist, dist).hit;
  }

  /**
   * 壁に当たるまでレイを飛ばし、到達点を返す(DDA)。照準線・弾・敵の視線に使う。
   * dx, dy は正規化済みの方向。
   */
  raycastWall(x: number, y: number, dx: number, dy: number, maxDist: number): { x: number; y: number; hit: boolean } {
    const ts = this.tileSize;
    let tx = Math.floor(x / ts);
    let ty = Math.floor(y / ts);
    if (this.blocksSight(tx, ty)) return { x, y, hit: true };

    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? Math.abs(ts / dx) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(ts / dy) : Infinity;
    let tMaxX = stepX > 0 ? ((tx + 1) * ts - x) / dx : stepX < 0 ? (tx * ts - x) / dx : Infinity;
    let tMaxY = stepY > 0 ? ((ty + 1) * ts - y) / dy : stepY < 0 ? (ty * ts - y) / dy : Infinity;

    let t = 0;
    for (let i = 0; i < 256; i++) {
      if (tMaxX < tMaxY) {
        t = tMaxX;
        tMaxX += tDeltaX;
        tx += stepX;
      } else {
        t = tMaxY;
        tMaxY += tDeltaY;
        ty += stepY;
      }
      if (t >= maxDist) break;
      if (this.blocksSight(tx, ty)) {
        return { x: x + dx * t, y: y + dy * t, hit: true };
      }
    }
    return { x: x + dx * maxDist, y: y + dy * maxDist, hit: false };
  }
}
