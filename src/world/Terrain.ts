import Phaser from 'phaser';
import sheet from '../assets/map/sheet.json';
import { FLOOR_TONE, PLANTS } from '../config/balance';
import { TEX_SCALE } from '../ui/view';
import { bakeStamps, hasRaw, layTiles, type Stamp } from './bake';
import type { MapData, TilePos } from './MapData';
import { TEX, TILE_INDEX } from './Textures';

/** 重なりの順。床、草、壁の影、(キャラの影は RIG.shadowDepth)、壁。壁を上にして、影が高い壁の上に乗って見えないようにする */
const DEPTH = { plant: 0.1, shadow: 0.2, wall: 0.4 } as const;

/** 茂みの葉先と影がタイルからはみ出してよい幅(px) */
const PLANT_MARGIN = 44;

const WALL_TILES: Record<string, number[]> = sheet.wall;
const SKIRT_TILES: Record<string, number> = sheet.skirt;
const SHADOW_TILES: Record<string, number> = sheet.shadow;

/** 床・壁・茂みを並べる。画像が読めていなければ、図形のタイルで表示する */
export function buildTerrain(scene: Phaser.Scene, layer: Phaser.GameObjects.Layer, map: MapData): void {
  const size = map.tileSize;
  if (!scene.textures.exists(TEX.mapTiles)) {
    layer.add(layTiles(scene, TEX.tiles, plainTiles(map), size));
    return;
  }
  const walls = wallTiles(map);
  const floor = layTiles(scene, TEX.mapTiles, floorTiles(map), size);
  floor.forEachTile((tile) => (tile.tint = floorTint(tile.x, tile.y)));
  layer.add(floor);
  layer.add(layTiles(scene, TEX.mapTiles, walls, size).setDepth(DEPTH.wall));
  layer.add(layTiles(scene, TEX.mapTiles, shadowTiles(map), size).setDepth(DEPTH.shadow));
  if (hasRaw(scene.textures, TEX.mapPlants)) plantBushes(scene, layer, map);
}

function plainTiles(map: MapData): number[][] {
  return map.tiles.map((row, ty) =>
    row.map((kind, tx) => {
      if (kind === 'wall') return TILE_INDEX.wall;
      if (kind === 'bush') return TILE_INDEX.bush;
      return (tx + ty) % 2 === 0 ? TILE_INDEX.floorA : TILE_INDEX.floorB;
    }),
  );
}

/** 場所から決まる 0〜1 の数。同じ場所はいつも同じ見た目にする */
function noise(tx: number, ty: number, salt: number): number {
  let h = Math.imul(tx + 1, 374761393) ^ Math.imul(ty + 1, 668265263) ^ Math.imul(salt + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

const pick = <T>(list: readonly T[], n: number): T => list[Math.floor(n * list.length)];

/** マップの外は壁とみなさない(外周の壁にも、外側の面を付けるため) */
const wallAt = (map: MapData, tx: number, ty: number): boolean => map.tiles[ty]?.[tx] === 'wall';

/** まわりの壁とのつながり方。書き方は tools/genmaptiles.py の wall() と同じ */
function wallMask(map: MapData, tx: number, ty: number): string {
  const at = (dx: number, dy: number) => wallAt(map, tx + dx, ty + dy);
  const [n, e, s, w] = [at(0, -1), at(1, 0), at(0, 1), at(-1, 0)];
  const sides = `${n ? 'N' : ''}${e ? 'E' : ''}${s ? 'S' : ''}${w ? 'W' : ''}`;
  const corners = [n && e && at(1, -1), s && e && at(1, 1), s && w && at(-1, 1), n && w && at(-1, -1)];
  return sides + corners.map((on, i) => (on ? i + 1 : '')).join('');
}

function floorTiles(map: MapData): number[][] {
  const { floor } = sheet;
  const out: number[][] = [];
  map.tiles.forEach((row, ty) => {
    const line: number[] = [];
    row.forEach((kind, tx) => {
      // 近くに同じタイルがあると、くり返しの模様に見える
      const near = [line[tx - 1], line[tx - 2], out[ty - 1]?.[tx], out[ty - 1]?.[tx - 1], out[ty - 1]?.[tx + 1]];
      let i = Math.floor(noise(tx, ty, 0) * floor.length);
      while (near.includes(floor[i % floor.length])) i += 5;
      line.push(kind === 'wall' ? -1 : floor[i % floor.length]);
    });
    out.push(line);
  });
  return out;
}

/** 床の明るさを、広い範囲でゆるやかに変える。どこも同じ明るさだと、のっぺりして見える */
function floorTint(tx: number, ty: number): number {
  const { cell, darkest } = FLOOR_TONE;
  const [x, y] = [tx / cell, ty / cell];
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const { Linear, SmoothStep } = Phaser.Math;
  const at = (dx: number, dy: number) => noise(x0 + dx, y0 + dy, 20);
  const across = SmoothStep(x - x0, 0, 1);
  const tone = Linear(Linear(at(0, 0), at(1, 0), across), Linear(at(0, 1), at(1, 1), across), SmoothStep(y - y0, 0, 1));
  const v = Math.round(255 * Linear(darkest, 1, tone));
  // 暗い所ほど、少し青く沈ませる
  return Phaser.Display.Color.GetColor(v, v, Math.min(255, v + Math.round((255 - v) * 0.35)));
}

/** 模様が2通りの壁は1マスおきに替え、同じ模様が並ばないようにする */
const wallTile = (tiles: number[], tx: number, ty: number): number => (tiles.length === 2 ? tiles[(tx + ty) % 2] : pick(tiles, noise(tx, ty, 0)));

/** 壁と、壁の手前の面のうち1つ南の床にはみ出す分 */
function wallTiles(map: MapData): number[][] {
  const wall = (tx: number, ty: number) => (wallAt(map, tx, ty) ? wallTile(WALL_TILES[wallMask(map, tx, ty)], tx, ty) : -1);
  return map.tiles.map((row, ty) => row.map((kind, tx) => (kind === 'wall' ? wall(tx, ty) : (SKIRT_TILES[wall(tx, ty - 1)] ?? -1))));
}

function shadowTiles(map: MapData): number[][] {
  return map.tiles.map((row, ty) =>
    row.map((kind, tx) => {
      if (kind === 'wall') return -1;
      const bits = (wallAt(map, tx - 1, ty) ? 1 : 0) + (wallAt(map, tx, ty - 1) ? 2 : 0) + (wallAt(map, tx - 1, ty - 1) ? 4 : 0);
      return SHADOW_TILES[bits] ?? -1;
    }),
  );
}

/** つながっている茂みを、かたまりに分ける */
function bushGroups(map: MapData): TilePos[][] {
  const left = [...map.bushes];
  const groups: TilePos[][] = [];
  while (left.length > 0) {
    const group = left.splice(0, 1);
    for (const at of group) {
      for (let i = left.length - 1; i >= 0; i--) {
        if (Math.abs(left[i].tx - at.tx) <= 1 && Math.abs(left[i].ty - at.ty) <= 1) group.push(...left.splice(i, 1));
      }
    }
    groups.push(group);
  }
  return groups;
}

/** 茂みを、かたまりごとに1枚の画像にして置く。株を1つずつ置くと、毎フレームの処理が重くなる */
function plantBushes(scene: Phaser.Scene, layer: Phaser.GameObjects.Layer, map: MapData): void {
  const size = map.tileSize;
  bushGroups(map).forEach((group, i) => {
    const x0 = Math.min(...group.map((t) => t.tx)) * size - PLANT_MARGIN;
    const y0 = Math.min(...group.map((t) => t.ty)) * size - PLANT_MARGIN;
    const x1 = (Math.max(...group.map((t) => t.tx)) + 1) * size + PLANT_MARGIN;
    const y1 = (Math.max(...group.map((t) => t.ty)) + 1) * size + PLANT_MARGIN;
    const key = `${TEX.mapPlants}_${i}`;
    // マップは毎回同じなので、2回目からの出撃では作り直さない
    if (!scene.textures.exists(key)) bakeStamps(scene.textures, TEX.mapPlants, key, x1 - x0, y1 - y0, bushStamps(map, group, x0, y0));
    layer.add(scene.add.image(x0, y0, key).setOrigin(0).setScale(1 / TEX_SCALE).setDepth(DEPTH.plant));
  });
}

/** 茂みのタイルごとに、下草と株を少しずつずらして並べる */
function bushStamps(map: MapData, group: readonly TilePos[], x0: number, y0: number): Stamp[] {
  const size = map.tileSize;
  const half = size / 2;
  const { under, soil, shrub, fern, shade } = sheet.plants;
  const bushAt = (tx: number, ty: number) => map.tiles[ty]?.[tx] === 'bush';
  const stamp = (from: number[], x: number, y: number, more: Partial<Stamp> = {}): Stamp => ({ from, x, y, scale: 1, angle: 0, flip: false, alpha: 1, ...more });
  const earth: Stamp[] = [];
  const shades: Stamp[] = [];
  const ground: Stamp[] = [];
  const back: Stamp[] = [];
  const front: Stamp[] = [];
  for (const { tx, ty } of group) {
    const x = tx * size + half - x0;
    const y = ty * size + half - y0;
    const rand = (salt: number) => noise(tx, ty, salt);
    const spread = (salt: number) => rand(salt) * 2 - 1;
    shades.push(stamp(shade[0], x + PLANTS.shade[0], y + PLANTS.shade[1]));
    earth.push(stamp(pick(soil, rand(12)), x, y, { angle: Math.floor(rand(13) * 4) * 90 }));
    ground.push(stamp(under[0], x, y, { angle: Math.floor(rand(1) * 4) * 90 }));
    // 茂みどうしの間は、暗い下草と奥の株で埋めて、床を見せない
    const right = bushAt(tx + 1, ty);
    const below = bushAt(tx, ty + 1);
    if (right) ground.push(stamp(under[0], x + half, y, { scale: 0.9 }));
    if (below) ground.push(stamp(under[0], x, y + half, { scale: 0.9 }));
    if (right && below && bushAt(tx + 1, ty + 1)) back.push(stamp(pick(shrub, rand(2)), x + half, y + half, { scale: 0.95, alpha: PLANTS.backAlpha }));
    // シダは株の角から葉先をのぞかせる
    const corner = size * 0.36;
    if (rand(3) < PLANTS.fern) back.push(stamp(pick(fern, rand(4)), x + (rand(5) < 0.5 ? -corner : corner), y + corner, { scale: 0.9 }));
    front.push(
      stamp(pick(shrub, rand(6)), x + spread(7) * PLANTS.jitter, y + spread(8) * PLANTS.jitter, {
        scale: Phaser.Math.Linear(PLANTS.scale[0], PLANTS.scale[1], rand(9)),
        angle: spread(10) * PLANTS.tiltDeg,
        flip: rand(11) < 0.5,
      }),
    );
  }
  // 斜め上から見ているので、手前の株ほど上に重ねる
  front.sort((a, b) => a.y - b.y);
  return [...earth, ...shades, ...ground, ...back, ...front];
}
