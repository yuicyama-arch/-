import Phaser from 'phaser';
import { ENEMIES, PLAYER, WORLD, type WeaponId } from '../config/balance';
import { bakeTexture, bakeTiles } from './bake';

/**
 * 画像を図形から生成する。
 * 差し替える時は、ここのキー名の PNG を src/assets/skins に置く(向きと大きさの決まりは同じ場所の CREDITS.md)。
 */
export const TEX = {
  tiles: 'tiles',
  player: 'player',
  grunt: 'grunt',
  rusher: 'rusher',
  marksman: 'marksman',
  slash: 'fx_slash',
  muzzle: 'fx_muzzle',
  spark: 'fx_spark',
  casing: 'fx_casing',
  hole: 'fx_hole',
  hitMarker: 'fx_hit_marker',
  killMarker: 'fx_kill_marker',
  killFlash: 'fx_kill_flash',
  killRing: 'fx_kill_ring',
  vignette: 'fx_vignette',
  crate: 'crate',
  milcrate: 'milcrate',
  scrap: 'loot_scrap',
  ammo: 'loot_ammo',
  blueprint: 'loot_blueprint',
  knob: 'stick_knob',
  base: 'stick_base',
} as const;

/** キルの光と輪の画像の一辺(px)。拡大率の計算に使う */
export const KILL_FX_TEX_SIZE = 128;

/** スティックの土台の画像の半径(px)。拡大率の計算に使う */
export const STICK_BASE_RADIUS = 78;

/** 自機が持つ銃(右向き。右端が銃口) */
export const GUN_TEX: Record<WeaponId, string> = {
  ar_rhino: 'gun_ar',
  smg_hornet: 'gun_smg',
  sg_bulldog: 'gun_sg',
  dmr_heron: 'gun_dmr',
};

/** タイルセット内のインデックス */
export const TILE_INDEX = {
  floorA: 0,
  floorB: 1,
  wall: 2,
  bush: 3,
} as const;

export function generateTextures(scene: Phaser.Scene): void {
  const ts = WORLD.tileSize;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);

  // --- タイルセット(横一列) ---
  // 床A
  g.fillStyle(0x2a2f36);
  g.fillRect(ts * TILE_INDEX.floorA, 0, ts, ts);
  g.fillStyle(0x2e343c);
  g.fillRect(ts * TILE_INDEX.floorA + 6, 6, 10, 10);
  g.fillRect(ts * TILE_INDEX.floorA + 40, 36, 8, 8);
  // 床B(わずかに明暗差をつけて移動が分かるようにする)
  g.fillStyle(0x272c32);
  g.fillRect(ts * TILE_INDEX.floorB, 0, ts, ts);
  g.fillStyle(0x2c3138);
  g.fillRect(ts * TILE_INDEX.floorB + 30, 12, 8, 8);
  g.fillRect(ts * TILE_INDEX.floorB + 12, 44, 12, 6);
  // 壁
  g.fillStyle(0x596273);
  g.fillRect(ts * TILE_INDEX.wall, 0, ts, ts);
  g.fillStyle(0x6f7a8d);
  g.fillRect(ts * TILE_INDEX.wall + 2, 2, ts - 4, ts - 4);
  g.fillStyle(0x4a5262);
  g.fillRect(ts * TILE_INDEX.wall + 2, ts - 10, ts - 4, 8);
  // 茂み(床の上に葉の塊)
  g.fillStyle(0x2a2f36);
  g.fillRect(ts * TILE_INDEX.bush, 0, ts, ts);
  g.fillStyle(0x1f5a35);
  g.fillCircle(ts * TILE_INDEX.bush + 22, 24, 20);
  g.fillCircle(ts * TILE_INDEX.bush + 44, 30, 18);
  g.fillCircle(ts * TILE_INDEX.bush + 30, 44, 18);
  g.fillStyle(0x2f7a48);
  g.fillCircle(ts * TILE_INDEX.bush + 20, 22, 11);
  g.fillCircle(ts * TILE_INDEX.bush + 42, 28, 9);
  g.fillCircle(ts * TILE_INDEX.bush + 30, 42, 9);
  bakeTiles(g, TEX.tiles, 4, ts);
  g.clear();

  // --- プレイヤー(右向き基準。先端の三角で向きが分かる) ---
  const pr = PLAYER.radius;
  const size = pr * 2 + 8;
  const c = size / 2;
  g.fillStyle(0x0f1216, 0.6);
  g.fillCircle(c + 1, c + 2, pr + 1);
  g.fillStyle(0xf2b532);
  g.fillCircle(c, c, pr);
  g.fillStyle(0x1b1f26);
  g.fillTriangle(c + pr + 3, c, c + 2, c - 7, c + 2, c + 7);
  g.fillStyle(0xffe08a);
  g.fillCircle(c - 3, c - 3, pr * 0.35);
  bakeTexture(g, TEX.player, size, size);
  g.clear();

  // --- キルの光(中心ほど明るい)と輪 ---
  const kc = KILL_FX_TEX_SIZE / 2;
  for (let i = 1; i <= 8; i++) g.fillStyle(0xffffff, 0.22).fillCircle(kc, kc, kc * (1 - (i - 1) / 9));
  bakeTexture(g, TEX.killFlash, KILL_FX_TEX_SIZE, KILL_FX_TEX_SIZE);
  g.clear();
  g.lineStyle(7, 0xffffff, 1).strokeCircle(kc, kc, kc - 5);
  bakeTexture(g, TEX.killRing, KILL_FX_TEX_SIZE, KILL_FX_TEX_SIZE);
  g.clear();

  // --- 自機の銃(本体と別にして反動で動かす) ---
  const gun = (id: WeaponId, w: number, h: number, body: () => void) => {
    g.fillStyle(0x14171c);
    body();
    bakeTexture(g, GUN_TEX[id], w, h);
    g.clear();
  };
  gun('ar_rhino', 44, 18, () => {
    g.fillRect(0, 6, 30, 6).fillRect(30, 8, 14, 2);
    g.fillStyle(0x8a94a3).fillRect(2, 7, 26, 2);
  });
  gun('smg_hornet', 32, 14, () => {
    g.fillRect(0, 4, 24, 7).fillRect(24, 5, 8, 4).fillRect(10, 10, 5, 4);
    g.fillStyle(0x4b535e).fillRect(1, 5, 22, 2).fillRect(25, 6, 7, 1);
    g.fillStyle(0x5fc7c0).fillRect(4, 8, 12, 1.5);
  });
  gun('sg_bulldog', 40, 14, () => {
    g.fillRect(0, 3, 16, 8).fillRect(14, 4, 26, 6);
    g.fillStyle(0x8a5630).fillRect(1, 4, 9, 6).fillRect(18, 3, 11, 8);
    g.fillStyle(0xb0703a).fillRect(1, 4, 9, 2).fillRect(18, 3, 11, 2);
    g.fillStyle(0x6b7480).fillRect(30, 5, 10, 1.5).fillRect(30, 7.5, 10, 1);
  });
  gun('dmr_heron', 54, 14, () => {
    g.fillRect(0, 4, 28, 7).fillRect(28, 6, 22, 3).fillRect(48, 5, 6, 5).fillRect(6, 1, 14, 4);
    g.fillStyle(0x4b535e).fillRect(1, 5, 26, 2).fillRect(28, 6, 20, 1);
    g.fillStyle(0x7ab8ff).fillRect(18, 1.5, 2, 3);
  });

  // --- 敵(右向き)。色だけでなく輪郭でも見分けられるようにする ---
  // グラント: 丸い体に短い銃
  const gr = ENEMIES.grunt.radius;
  const gc = gr + 10;
  g.fillStyle(0x0f1216, 0.6).fillCircle(gc + 1, gc + 2, gr + 1);
  g.fillStyle(0x14171c).fillRect(gc + 4, gc + 2, gr + 5, 5);
  g.fillStyle(0xd2503f).fillCircle(gc, gc, gr);
  g.fillStyle(0x7d2a22).fillCircle(gc, gc, gr * 0.55);
  g.fillStyle(0xffd0c4).fillRect(gc + 5, gc - 5, 4, 10);
  bakeTexture(g, TEX.grunt, gc * 2, gc * 2);
  g.clear();
  // ラッシャー: 前へ突き出た角
  const rr = ENEMIES.rusher.radius;
  const rc = rr + 12;
  g.fillStyle(0x0f1216, 0.6).fillCircle(rc + 1, rc + 2, rr + 1);
  g.fillStyle(0xf4e3b8);
  g.fillTriangle(rc + 4, rc - 15, rc + 13, rc - 7, rc + rr + 11, rc - 13);
  g.fillTriangle(rc + 4, rc + 15, rc + 13, rc + 7, rc + rr + 11, rc + 13);
  g.fillStyle(0xe8842c).fillCircle(rc, rc, rr);
  g.fillStyle(0x8a4410).fillCircle(rc - 2, rc, rr * 0.55);
  g.fillStyle(0xfff0d0).fillRect(rc + 7, rc - 7, 4, 4).fillRect(rc + 7, rc + 3, 4, 4);
  bakeTexture(g, TEX.rusher, rc * 2, rc * 2);
  g.clear();
  // マークスマン: 細身で長い銃
  const mr = ENEMIES.marksman.radius;
  const mc = mr + 20;
  g.fillStyle(0x0f1216, 0.6).fillCircle(mc + 1, mc + 2, mr + 1);
  g.fillStyle(0x14171c).fillRect(mc, mc + 1, mr + 19, 4);
  g.fillStyle(0xa45be0).fillCircle(mc, mc, mr);
  g.fillStyle(0x4f2375).fillCircle(mc, mc, mr * 0.55);
  g.fillStyle(0xff5a4a).fillCircle(mc + 7, mc, 3);
  bakeTexture(g, TEX.marksman, mc * 2, mc * 2);
  g.clear();

  // --- 近接攻撃の跡(右向きの弧) ---
  g.lineStyle(7, 0xffffff, 0.9);
  g.beginPath();
  g.arc(4, 36, 30, -1.1, 1.1);
  g.strokePath();
  bakeTexture(g, TEX.slash, 40, 72);
  g.clear();

  // --- 発砲炎(右向き。左端が銃口) ---
  g.fillStyle(0xff9d2e, 0.85);
  g.fillTriangle(0, 6, 0, 22, 34, 14);
  g.fillTriangle(2, 14, 14, 0, 12, 14);
  g.fillTriangle(2, 14, 14, 28, 12, 14);
  g.fillStyle(0xfff3c4);
  g.fillTriangle(0, 9, 0, 19, 22, 14);
  bakeTexture(g, TEX.muzzle, 34, 28);
  g.clear();

  // --- 火花・薬莢・弾痕(色は使う側で付ける) ---
  g.fillStyle(0xffffff);
  g.fillRect(0, 0, 6, 6);
  bakeTexture(g, TEX.spark, 6, 6);
  g.clear();
  g.fillStyle(0xe0b04a);
  g.fillRect(0, 0, 7, 3);
  bakeTexture(g, TEX.casing, 7, 3);
  g.clear();
  g.fillStyle(0x0d0f12, 0.55);
  g.fillCircle(6, 6, 6);
  g.fillStyle(0x0d0f12);
  g.fillCircle(6, 6, 3);
  bakeTexture(g, TEX.hole, 12, 12);
  g.clear();

  // --- ヒットマーカー(中央の空いた X) ---
  g.lineStyle(3, 0xffffff);
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    g.lineBetween(14 + sx * 5, 14 + sy * 5, 14 + sx * 12, 14 + sy * 12);
  }
  bakeTexture(g, TEX.hitMarker, 28, 28);
  g.clear();

  // --- キルアイコン(ドクロ) ---
  g.fillStyle(0xffffff);
  g.fillCircle(16, 13, 11);
  g.fillRect(10, 20, 12, 8);
  g.fillStyle(0x14171c);
  g.fillCircle(12, 14, 3);
  g.fillCircle(20, 14, 3);
  g.fillRect(13, 23, 2, 5);
  g.fillRect(17, 23, 2, 5);
  bakeTexture(g, TEX.killMarker, 32, 30);
  g.clear();

  // --- 木箱 ---
  g.fillStyle(0x0f1216, 0.5).fillRect(3, 4, 36, 36);
  g.fillStyle(0x6b4a2a).fillRect(0, 0, 36, 36);
  g.fillStyle(0x9a6c3d).fillRect(3, 3, 30, 30);
  g.lineStyle(3, 0x6b4a2a).lineBetween(4, 4, 32, 32).lineBetween(32, 4, 4, 32);
  bakeTexture(g, TEX.crate, 40, 40);
  g.clear();

  // --- 軍用箱(木箱より大きく、星印) ---
  g.fillStyle(0x0f1216, 0.5).fillRect(3, 4, 52, 36);
  g.fillStyle(0x2f4a35).fillRect(0, 0, 52, 36);
  g.fillStyle(0x4d7553).fillRect(3, 3, 46, 30);
  g.fillStyle(0x2f4a35).fillRect(3, 16, 46, 3);
  g.fillStyle(0xf2d15a).fillCircle(26, 17, 7);
  g.fillStyle(0x4d7553).fillCircle(26, 17, 3);
  bakeTexture(g, TEX.milcrate, 56, 40);
  g.clear();

  // --- 物資 ---
  // スクラップ(ナット)
  g.fillStyle(0xf2b532).fillPoints(hexagon(10, 10, 9), true);
  g.fillStyle(0x7a5510).fillCircle(10, 10, 4);
  bakeTexture(g, TEX.scrap, 20, 20);
  g.clear();
  // 弾薬
  for (const x of [2, 8, 14]) {
    g.fillStyle(0xd9a441).fillRect(x, 7, 4, 11);
    g.fillStyle(0xf4e3b8).fillTriangle(x, 7, x + 4, 7, x + 2, 1);
  }
  bakeTexture(g, TEX.ammo, 20, 20);
  g.clear();
  // 設計図のかけら
  g.fillStyle(0x3f8fe0).fillPoints([new Phaser.Geom.Point(2, 2), new Phaser.Geom.Point(18, 2), new Phaser.Geom.Point(18, 13), new Phaser.Geom.Point(12, 18), new Phaser.Geom.Point(2, 18)], true);
  g.lineStyle(1.5, 0xd6ebff).strokeRect(5, 5, 7, 6).lineBetween(5, 14, 11, 14);
  bakeTexture(g, TEX.blueprint, 20, 20);
  g.clear();

  // --- スティック ---
  g.fillStyle(0xffffff, 0.08);
  g.fillCircle(80, 80, STICK_BASE_RADIUS);
  g.lineStyle(2, 0xffffff, 0.35);
  g.strokeCircle(80, 80, STICK_BASE_RADIUS);
  bakeTexture(g, TEX.base, 160, 160);
  g.clear();

  g.fillStyle(0xffffff, 0.55);
  g.fillCircle(40, 40, 38);
  g.lineStyle(2, 0xffffff, 0.9);
  g.strokeCircle(40, 40, 38);
  bakeTexture(g, TEX.knob, 80, 80);
  g.destroy();

  // --- 被弾時に画面の縁を染めるグラデーション ---
  const vignette = scene.textures.createCanvas(TEX.vignette, 128, 128);
  if (vignette) {
    const ctx = vignette.getContext();
    const grad = ctx.createRadialGradient(64, 64, 34, 64, 64, 88);
    grad.addColorStop(0, 'rgba(255,40,30,0)');
    grad.addColorStop(1, 'rgba(255,40,30,1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    vignette.refresh();
  }
}

function hexagon(cx: number, cy: number, r: number): Phaser.Geom.Point[] {
  return Array.from({ length: 6 }, (_, i) => new Phaser.Geom.Point(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3)));
}
