import Phaser from 'phaser';
import { ENEMIES, GAIT, PLAYER, RIGS, WEAPONS, WORLD, type RigKind, type WeaponId } from '../config/balance';
import sheet from '../assets/map/sheet.json';
import { bakeTexture, bakeTileSheet, bakeTiles } from './bake';

/**
 * 画像を図形から生成する。
 * 差し替える時は、ここのキー名の PNG を src/assets/skins に置く(向きと大きさの決まりは同じ場所の CREDITS.md)。
 */
export const TEX = {
  tiles: 'tiles',
  mapTiles: 'map_tiles',
  mapPlants: 'map_plants',
  shadow: 'shadow',
  playerScarf: 'player_scarf',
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

/** 自機が持つ銃(右向きの横から見た姿。右端が銃口、上下の中央が銃身) */
export const GUN_TEX: Record<WeaponId, string> = {
  ar_rhino: 'gun_ar',
  smg_hornet: 'gun_smg',
  sg_bulldog: 'gun_sg',
  dmr_heron: 'gun_dmr',
};

/** キャラの体の部品のキー名 */
export const rigTex = (kind: RigKind) => ({
  torso: kind,
  head: `${kind}_head`,
  arm: `${kind}_arm`,
  thigh: `${kind}_thigh`,
  shin: `${kind}_shin`,
  boot: `${kind}_boot`,
});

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
  bakeTileSheet(scene.textures, TEX.mapTiles, sheet.columns, ts);
  g.clear();

  // --- 足元の影。画像の中心が、キャラの当たり判定の中心 ---
  for (let i = 1; i <= 8; i++) g.fillStyle(0x000000, 0.09).fillEllipse(38, 42 + RIGS.grunt.hip.y + GAIT.hipHeight + 3.5, 44 - i * 4, 11 - i);
  bakeTexture(g, TEX.shadow, 80, 90);
  g.clear();

  // --- キャラの体の部品。スキンの画像が読めなかった時の代わり ---
  const character = (kind: RigKind, r: number, fill: number, dark: number, weapon: { length: number; thick: number; y: number; color: number }) => {
    const { thigh, shin } = RIGS[kind];
    const tex = rigTex(kind);
    const c = r + 4;
    g.fillStyle(0x0f1216).fillCircle(c, c, r + 1.5);
    g.fillStyle(fill).fillCircle(c, c, r);
    g.fillStyle(dark).fillCircle(c, c, r * 0.55);
    bakeTexture(g, tex.torso, c * 2, c * 2);
    g.clear();
    g.fillStyle(0x0f1216).fillCircle(15, 11, 9.5);
    g.fillStyle(fill).fillCircle(15, 11, 8.2);
    g.fillStyle(0x0f1216).fillRect(17, 9, 7, 4);
    bakeTexture(g, tex.head, 30, 30);
    g.clear();
    // 画像の中心が関節。腕は右へ、脚は下へ伸ばす
    g.fillStyle(weapon.color).fillRect(weapon.length, 20 + weapon.y - weapon.thick / 2, weapon.length, weapon.thick);
    bakeTexture(g, tex.arm, weapon.length * 2, 40);
    g.clear();
    for (const [key, length] of [[tex.thigh, thigh], [tex.shin, shin]] as const) {
      g.fillStyle(0x0f1216).fillRoundedRect(10, 16, 8, length + 7, 4);
      g.fillStyle(dark).fillRoundedRect(11, 17, 6, length + 5, 3);
      bakeTexture(g, key, 28, 40);
      g.clear();
    }
    g.fillStyle(0x0f1216).fillRoundedRect(10, 9, 14, 6, 2);
    bakeTexture(g, tex.boot, 28, 20);
    g.clear();
  };
  const steelGray = 0x14171c;
  character('player', PLAYER.radius, 0xf2b532, 0xffe08a, { length: 20, thick: 5, y: 0, color: 0xf2b532 });
  character('grunt', ENEMIES.grunt.radius, 0xd2503f, 0x7d2a22, { length: RIGS.grunt.muzzle.x, thick: 5, y: RIGS.grunt.muzzle.y, color: steelGray });
  character('rusher', ENEMIES.rusher.radius, 0xe8842c, 0x8a4410, { length: 34, thick: 9, y: 0, color: 0xf4e3b8 });
  character('marksman', ENEMIES.marksman.radius, 0xa45be0, 0x4f2375, { length: RIGS.marksman.muzzle.x, thick: 4, y: RIGS.marksman.muzzle.y, color: steelGray });
  g.fillStyle(0xf2b532).fillRoundedRect(4, 22, 20, 4, 2);
  bakeTexture(g, TEX.playerScarf, 48, 48);
  g.clear();

  // --- キルの光(中心ほど明るい)と輪 ---
  const kc = KILL_FX_TEX_SIZE / 2;
  for (let i = 1; i <= 8; i++) g.fillStyle(0xffffff, 0.22).fillCircle(kc, kc, kc * (1 - (i - 1) / 9));
  bakeTexture(g, TEX.killFlash, KILL_FX_TEX_SIZE, KILL_FX_TEX_SIZE);
  g.clear();
  g.lineStyle(7, 0xffffff, 1).strokeCircle(kc, kc, kc - 5);
  bakeTexture(g, TEX.killRing, KILL_FX_TEX_SIZE, KILL_FX_TEX_SIZE);
  g.clear();

  // --- 自機の銃(横から見た姿。体と腕の絵に合わせて黒い縁を付ける) ---
  const part = (color: number, light: number, x: number, y: number, w: number, h: number) => {
    g.fillStyle(0x0b0d10).fillRect(x - 0.8, y - 0.8, w + 1.6, h + 1.6);
    g.fillStyle(color).fillRect(x, y, w, h);
    g.fillStyle(light).fillRect(x, y, w, Math.min(1.2, h / 3));
  };
  const steel = (x: number, y: number, w: number, h: number) => part(0x353b45, 0x67707d, x, y, w, h);
  const wood = (x: number, y: number, w: number, h: number) => part(0x8a5630, 0xc08349, x, y, w, h);
  const gun = (id: WeaponId, body: () => void) => {
    body();
    bakeTexture(g, GUN_TEX[id], WEAPONS[id].barrel - 5, 24, 2);
    g.clear();
  };
  gun('ar_rhino', () => {
    steel(1, 10, 12, 5);
    steel(12, 9, 20, 6);
    steel(20, 15, 4, 7);
    steel(32, 11, 18, 2.5);
  });
  gun('smg_hornet', () => {
    steel(1, 11, 10, 2.5);
    steel(1, 10, 2.5, 7);
    steel(15, 14, 3, 5);
    steel(20, 14, 4, 8.5);
    steel(28, 10.8, 12, 2.4);
    steel(10, 8.5, 19, 6.5);
    g.fillStyle(0x5fc7c0).fillRect(12, 11.5, 14, 1.4);
  });
  gun('sg_bulldog', () => {
    wood(1, 11, 11, 5);
    steel(15, 14, 3, 5);
    steel(24, 13, 19, 2.4);
    steel(24, 10, 24.2, 2.6);
    steel(11, 9, 14, 6.5);
    wood(27, 12, 11, 4.4);
  });
  gun('dmr_heron', () => {
    steel(1, 10, 13, 6);
    steel(15, 14, 3, 5);
    steel(23, 14, 5, 5);
    steel(18, 7, 2, 3);
    steel(27, 7, 2, 3);
    steel(46, 11, 11, 2.2);
    steel(55, 10, 5.2, 4);
    steel(32, 9.8, 15, 4.6);
    steel(13, 9, 20, 6);
    steel(15, 3.5, 17, 4);
    g.fillStyle(0x7ab8ff).fillRect(30.5, 3.8, 1.5, 3.4);
  });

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
