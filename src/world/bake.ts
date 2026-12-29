import Phaser from 'phaser';
import { SOUND } from '../config/balance';
import { TEX_SCALE } from '../ui/view';

/** スキン画像の細かさ。画像の 6 画素が、ゲーム内の 1px になる */
const SKIN_PX = 6;
/** タイルの周りに、同じ色を広げておく幅(画素)。隣のタイルの色が継ぎ目ににじむのを防ぐ */
const TILE_PAD = 2;

/** src/assets/skins に「画像のキー名.png」を置くと、図形の代わりに使われる */
const SKINS = Object.entries(
  import.meta.glob<string>('../assets/skins/*.png', { eager: true, query: '?url', import: 'default' }),
).map(([path, url]) => ({ key: path.replace(/^.*\/|\.png$/g, ''), url }));

/** src/assets/map の画像。キー名は「map_ファイル名」。tools/genmaptiles.py が作る */
const MAP_IMAGES = Object.entries(
  import.meta.glob<string>('../assets/map/*.webp', { eager: true, query: '?url', import: 'default' }),
).map(([path, url]) => ({ key: `map_${path.replace(/^.*\/|\.webp$/g, '')}`, url }));

/** src/assets/chars の画像。キー名は「chars_ファイル名」。tools/packchars.py が作る。細かさを変えずにそのまま使う */
const CHAR_IMAGES = Object.entries(
  import.meta.glob<string>('../assets/chars/*.webp', { eager: true, query: '?url', import: 'default' }),
).map(([path, url]) => ({ key: `chars_${path.replace(/^.*\/|\.webp$/g, '')}`, url }));

/** マップの画像の細かさ。画像の 3 画素が、ゲーム内の 1px になる */
const MAP_PX = 3;

const rawKey = (key: string) => `raw_${key}`;

export function loadSkins(scene: Phaser.Scene): void {
  const wait = { responseType: 'blob', timeout: SOUND.loadTimeoutMs } as const;
  for (const { key, url } of [...SKINS, ...MAP_IMAGES]) scene.load.image(rawKey(key), url, wait);
  for (const { key, url } of CHAR_IMAGES) scene.load.image(key, url, wait);
}

/**
 * 図形を、画面の細かさに合わせて画像にする。w と h はゲーム内での大きさ。スキンが読めていればそちらを使う。
 * 武器選択のように拡大して見せるものは、detail でその分だけ細かくしておく
 */
export function bakeTexture(g: Phaser.GameObjects.Graphics, key: string, w: number, h: number, detail = 1): void {
  const { textures } = g.scene;
  const scale = TEX_SCALE * detail;
  if (textures.exists(rawKey(key))) {
    bakeSkin(textures, key, scale);
    return;
  }
  g.setScale(scale).generateTexture(key, w * scale, h * scale).setScale(1);
  setGameSize(textures.get(key), w, h);
}

/** 縮小のちらつきが出ないよう、画面に出る大きさまで先に縮めておく */
function bakeSkin(textures: Phaser.Textures.TextureManager, key: string, scale: number): void {
  const image = textures.get(rawKey(key)).getSourceImage() as HTMLImageElement;
  const w = image.width / SKIN_PX;
  const h = image.height / SKIN_PX;
  const baked = textures.createCanvas(key, w * scale, h * scale);
  if (!baked) return;
  const ctx = baked.getContext();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, baked.width, baked.height);
  baked.refresh();
  setGameSize(baked, w, h);
  textures.remove(rawKey(key));
}

/** 画素は細かいまま、ゲーム内では w×h の画像として扱わせる */
export function setGameSize(texture: Phaser.Textures.Texture, w: number, h: number): void {
  const frame = texture.get();
  const { u0, v0, u1, v1 } = frame;
  frame.setSize(w, h);
  Object.assign(frame, { u0, v0, u1, v1 });
}

/** 横一列に描いた count 枚のタイルを、継ぎ目がにじまない並びの画像にする */
export function bakeTiles(g: Phaser.GameObjects.Graphics, key: string, count: number, size: number): void {
  const { textures } = g.scene;
  const px = size * TEX_SCALE;
  const cell = px + TILE_PAD * 2;
  const strip = document.createElement('canvas');
  strip.width = px * count;
  strip.height = px;
  g.setScale(TEX_SCALE).generateTexture(strip as unknown as string, strip.width, px).setScale(1);
  const out = textures.createCanvas(key, cell * count, cell);
  if (!out) return;
  const ctx = out.getContext();
  for (let i = 0; i < count; i++) {
    ctx.drawImage(strip, i * px, 0, px, px, i * cell, 0, cell, cell);
    ctx.drawImage(strip, i * px, 0, px, px, i * cell + TILE_PAD, TILE_PAD, px, px);
  }
  out.refresh();
}

/** 縦横に並んだタイルの画像を、継ぎ目がにじまない並びにする。画像が読めていなければ何もしない */
export function bakeTileSheet(textures: Phaser.Textures.TextureManager, key: string, columns: number, size: number): void {
  if (!textures.exists(rawKey(key))) return;
  const image = textures.get(rawKey(key)).getSourceImage() as HTMLImageElement;
  const from = size * MAP_PX;
  const px = size * TEX_SCALE;
  const cell = px + TILE_PAD * 2;
  const rows = Math.round(image.height / from);
  const out = textures.createCanvas(key, cell * columns, cell * rows);
  if (!out) return;
  const ctx = out.getContext();
  ctx.imageSmoothingQuality = 'high';
  for (let i = 0; i < columns * rows; i++) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = col * cell;
    const y = row * cell;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cell, cell);
    ctx.clip();
    // 影のタイルは透けているので、重ねて描かず、はみ出す分を消してから描く
    ctx.drawImage(image, col * from, row * from, from, from, x, y, cell, cell);
    ctx.clearRect(x + TILE_PAD, y + TILE_PAD, px, px);
    ctx.drawImage(image, col * from, row * from, from, from, x + TILE_PAD, y + TILE_PAD, px, px);
    ctx.restore();
  }
  out.refresh();
  textures.remove(rawKey(key));
}

export interface Stamp {
  /** 元の絵の中の範囲 [x, y, 幅, 高さ](画素) */
  from: number[];
  /** 置く中心(px) */
  x: number;
  y: number;
  scale: number;
  /** 度 */
  angle: number;
  flip: boolean;
  alpha: number;
}

/** 部品の絵をいくつも並べて、w×h(px)の1枚の画像にする。使う時は 1 / TEX_SCALE 倍で置く */
export function bakeStamps(textures: Phaser.Textures.TextureManager, source: string, key: string, w: number, h: number, stamps: readonly Stamp[]): void {
  const image = textures.get(rawKey(source)).getSourceImage() as HTMLImageElement;
  const out = textures.createCanvas(key, w * TEX_SCALE, h * TEX_SCALE);
  if (!out) return;
  const ctx = out.getContext();
  ctx.imageSmoothingQuality = 'high';
  for (const { from, x, y, scale, angle, flip, alpha } of stamps) {
    const [sx, sy, sw, sh] = from;
    ctx.setTransform(TEX_SCALE, 0, 0, TEX_SCALE, x * TEX_SCALE, y * TEX_SCALE);
    ctx.rotate(Phaser.Math.DegToRad(angle));
    ctx.scale((flip ? -scale : scale) / MAP_PX, scale / MAP_PX);
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
  }
  out.refresh();
}

/** 読み込んだ元の絵があるか */
export const hasRaw = (textures: Phaser.Textures.TextureManager, key: string): boolean => textures.exists(rawKey(key));

/** bakeTiles か bakeTileSheet の画像を敷く。数字は、左上から何枚目のタイルか(-1 は何も置かない) */
export function layTiles(scene: Phaser.Scene, key: string, data: number[][], size: number): Phaser.Tilemaps.TilemapLayer {
  const px = size * TEX_SCALE;
  const tilemap = scene.make.tilemap({ data, tileWidth: px, tileHeight: px });
  const tileset = tilemap.addTilesetImage(key, key, px, px, TILE_PAD, TILE_PAD * 2);
  const layer = tileset && tilemap.createLayer(0, tileset, 0, 0);
  if (!layer) throw new Error('tileset missing');
  return layer.setScale(1 / TEX_SCALE);
}
