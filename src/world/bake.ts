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

const rawKey = (key: string) => `raw_${key}`;

export function loadSkins(scene: Phaser.Scene): void {
  for (const { key, url } of SKINS) scene.load.image(rawKey(key), url, { responseType: 'blob', timeout: SOUND.loadTimeoutMs });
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
function setGameSize(texture: Phaser.Textures.Texture, w: number, h: number): void {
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

/** bakeTiles の画像を敷く。row の数字は、左から何枚目のタイルか */
export function layTiles(scene: Phaser.Scene, key: string, data: number[][], size: number): Phaser.Tilemaps.TilemapLayer {
  const px = size * TEX_SCALE;
  const tilemap = scene.make.tilemap({ data, tileWidth: px, tileHeight: px });
  const tileset = tilemap.addTilesetImage(key, key, px, px, TILE_PAD, TILE_PAD * 2);
  const layer = tileset && tilemap.createLayer(0, tileset, 0, 0);
  if (!layer) throw new Error('tileset missing');
  return layer.setScale(1 / TEX_SCALE);
}
