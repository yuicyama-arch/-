import Phaser from 'phaser';
import { GRUNT, PLAYER, WORLD } from '../config/balance';

/**
 * v1 のプレースホルダー用テクスチャを図形から生成する。
 * 後で画像アセットに差し替える時はここのキー名を維持したまま load.image に置き換える。
 */
export const TEX = {
  tiles: 'tiles',
  player: 'player',
  gun: 'gun',
  grunt: 'grunt',
  muzzle: 'fx_muzzle',
  spark: 'fx_spark',
  casing: 'fx_casing',
  hole: 'fx_hole',
  hitMarker: 'fx_hit_marker',
  killMarker: 'fx_kill_marker',
  vignette: 'fx_vignette',
  knob: 'stick_knob',
  base: 'stick_base',
} as const;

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
  g.generateTexture(TEX.tiles, ts * 4, ts);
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
  g.generateTexture(TEX.player, size, size);
  g.clear();

  // --- 自機の銃(右向き。本体と別にして反動で動かす) ---
  g.fillStyle(0x14171c);
  g.fillRect(0, 1, 22, 6);
  g.fillStyle(0x8a94a3);
  g.fillRect(2, 2, 17, 2);
  g.generateTexture(TEX.gun, 22, 8);
  g.clear();

  // --- グラント(右向き。銃も一体) ---
  const gr = GRUNT.radius;
  const gc = gr + 10;
  g.fillStyle(0x0f1216, 0.6);
  g.fillCircle(gc + 1, gc + 2, gr + 1);
  g.fillStyle(0x14171c);
  g.fillRect(gc + 4, gc + 2, gr + 5, 5);
  g.fillStyle(0xd2503f);
  g.fillCircle(gc, gc, gr);
  g.fillStyle(0x7d2a22);
  g.fillCircle(gc, gc, gr * 0.55);
  g.fillStyle(0xffd0c4);
  g.fillRect(gc + 5, gc - 5, 4, 10);
  g.generateTexture(TEX.grunt, gc * 2, gc * 2);
  g.clear();

  // --- 発砲炎(右向き。左端が銃口) ---
  g.fillStyle(0xff9d2e, 0.85);
  g.fillTriangle(0, 6, 0, 22, 34, 14);
  g.fillTriangle(2, 14, 14, 0, 12, 14);
  g.fillTriangle(2, 14, 14, 28, 12, 14);
  g.fillStyle(0xfff3c4);
  g.fillTriangle(0, 9, 0, 19, 22, 14);
  g.generateTexture(TEX.muzzle, 34, 28);
  g.clear();

  // --- 火花・薬莢・弾痕(色は使う側で付ける) ---
  g.fillStyle(0xffffff);
  g.fillRect(0, 0, 6, 6);
  g.generateTexture(TEX.spark, 6, 6);
  g.clear();
  g.fillStyle(0xe0b04a);
  g.fillRect(0, 0, 7, 3);
  g.generateTexture(TEX.casing, 7, 3);
  g.clear();
  g.fillStyle(0x0d0f12, 0.55);
  g.fillCircle(6, 6, 6);
  g.fillStyle(0x0d0f12);
  g.fillCircle(6, 6, 3);
  g.generateTexture(TEX.hole, 12, 12);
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
  g.generateTexture(TEX.hitMarker, 28, 28);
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
  g.generateTexture(TEX.killMarker, 32, 30);
  g.clear();

  // --- スティック ---
  g.fillStyle(0xffffff, 0.08);
  g.fillCircle(80, 80, 78);
  g.lineStyle(2, 0xffffff, 0.35);
  g.strokeCircle(80, 80, 78);
  g.generateTexture(TEX.base, 160, 160);
  g.clear();

  g.fillStyle(0xffffff, 0.55);
  g.fillCircle(40, 40, 38);
  g.lineStyle(2, 0xffffff, 0.9);
  g.strokeCircle(40, 40, 38);
  g.generateTexture(TEX.knob, 80, 80);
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
