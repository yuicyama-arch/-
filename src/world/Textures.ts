import Phaser from 'phaser';
import chars from '../assets/chars/sheet.json';
import sheet from '../assets/map/sheet.json';
import { ENEMIES, PLAYER, RIG, WEAPONS, WORLD, type RigKind, type WeaponId } from '../config/balance';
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
  slash: 'fx_slash',
  muzzle: 'fx_muzzle',
  glow: 'fx_glow',
  smoke: 'fx_smoke',
  spark: 'fx_spark',
  casing: 'fx_casing',
  hole: 'fx_hole',
  hitMarker: 'fx_hit_marker',
  killMarker: 'fx_kill_marker',
  killFlash: 'fx_kill_flash',
  killRing: 'fx_kill_ring',
  vignette: 'fx_vignette',
  gateWide: 'gate_wide',
  gateTall: 'gate_tall',
  yardFadeWide: 'yard_fade_wide',
  yardFadeTall: 'yard_fade_tall',
  crate: 'crate',
  milcrate: 'milcrate',
  scrap: 'loot_scrap',
  ammo: 'loot_ammo',
  blueprint: 'loot_blueprint',
  scrapGround: 'loot_scrap_ground',
  ammoGround: 'loot_ammo_ground',
  blueprintGround: 'loot_blueprint_ground',
  knob: 'stick_knob',
  base: 'stick_base',
} as const;

/**
 * 脱出の扉の片側の絵の寸法(px)。壁より少し低い鉄の扉。
 * top は壁のマスの上端から扉の上端まで、face は上面の奥行き、height は手前の面を含めた高さ
 */
export const GATE_ART = { size: 64, top: 12, face: 24, height: 70, thickness: 38 } as const;

/** マップの外の、何もない所の色 */
export const VOID_COLOR = '#0b0d10';

/**
 * 扉の外の地面の広さ(マス)。side は扉の左右それぞれ、deep は外への奥行き。
 * lit は、扉から見て闇に消えるまでの [横, 奥行き](px)。その先も deep までは闇で覆い、歩いて行った自機を隠す
 */
export const YARD = { side: 3, deep: 5, lit: [190, 120] } as const;

/** 物資の絵の一辺(px)。icon はメニューなど、ground は床に落ちている姿(影つき)。tools/genloot.py と合わせる */
export const LOOT_ART = { icon: 24, ground: 48 } as const;

/** キルの光と輪の画像の一辺(px)。拡大率の計算に使う */
export const KILL_FX_TEX_SIZE = 128;

/** スティックの土台の画像の半径(px)。拡大率の計算に使う */
export const STICK_BASE_RADIUS = 78;

/** 武器選択の画面に出す銃(横から見た姿) */
export const GUN_TEX: Record<WeaponId, string> = {
  ar_rhino: 'gun_ar',
  smg_hornet: 'gun_smg',
  sg_bulldog: 'gun_sg',
  dmr_heron: 'gun_dmr',
};

/** キャラと、自機が持つ銃の、全方向の絵をまとめた画像。読めなければ plainTex の図形で表示する */
export const charTex = (kind: RigKind): string => `chars_${kind}`;
export const gunTex = (id: WeaponId): string => `chars_gun_${id}`;
/** 銃を持ち上げて照準器をのぞく構えの絵。構えごとに、部品名の後ろに番号(1 が持ち上げる途中、2 がのぞく構え)が付く */
export const aimTex = (key: string): string => `${key}_aim`;
/** 脚の影。どのキャラも同じ形なので、1組を使い回す */
export const STEPS_TEX = 'chars_steps';
export const plainTex = (kind: RigKind): string => `plain_${kind}`;

/** 上半身・銃・スカーフの絵の細かさ(1px あたりの画素)と、スカーフのコマ数。tools/genchars.py と合わせる */
export const CHAR_PARTS = { density: 3, scarfFrames: 4 } as const;

/** タイルセット内のインデックス */
export const TILE_INDEX = {
  floorA: 0,
  floorB: 1,
  wall: 2,
  bush: 3,
} as const;

/** まとめた画像を、「部品名_方向の番号」の絵に切り分ける。方向の数は、画像の customData に控える */
function cutChars(textures: Phaser.Textures.TextureManager): void {
  for (const [name, parts] of Object.entries<Record<string, number[][]>>(chars.sheets)) {
    const key = `chars_${name}`;
    if (!textures.exists(key)) continue;
    const texture = textures.get(key);
    for (const [part, frames] of Object.entries(parts)) {
      Object.assign(texture.customData, { [part]: frames.length });
      frames.forEach(([x, y, w, h, cx, cy], i) => {
        const frame = texture.add(`${part}_${i}`, 0, x, y, w, h);
        if (frame) Object.assign(frame, { customPivot: true, pivotX: cx / w, pivotY: cy / h });
      });
    }
  }
}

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

  // --- キャラ。絵が読めなかった時の代わりの図形と、足元の影 ---
  cutChars(scene.textures);
  for (let i = 1; i <= 8; i++) g.fillStyle(0x000000, 0.09).fillEllipse(40, 45 + RIG.feet, 44 - i * 4, 18 - i);
  bakeTexture(g, TEX.shadow, 80, 90);
  g.clear();
  const plain = (kind: RigKind, r: number, fill: number, dark: number) => {
    const reach = chars.kinds[kind].muzzles[0][0];
    g.fillStyle(0x14171c).fillRect(reach, reach - 2.5, reach, 5);
    g.fillStyle(0x0f1216).fillCircle(reach, reach, r + 1.5);
    g.fillStyle(fill).fillCircle(reach, reach, r);
    g.fillStyle(dark).fillCircle(reach, reach, r * 0.55);
    bakeTexture(g, plainTex(kind), reach * 2, reach * 2);
    g.clear();
  };
  plain('player', PLAYER.radius, 0xf2b532, 0xffe08a);
  plain('grunt', ENEMIES.grunt.radius, 0xd2503f, 0x7d2a22);
  plain('rusher', ENEMIES.rusher.radius, 0xe8842c, 0x8a4410);
  plain('marksman', ENEMIES.marksman.radius, 0xa45be0, 0x4f2375);

  // --- キルの輪 ---
  const kc = KILL_FX_TEX_SIZE / 2;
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

  // --- 物資。絵が読めなかった時の代わりの図形 ---
  const { icon, ground } = LOOT_ART;
  const loot = (key: string, groundKey: string, draw: (x: number, y: number) => void) => {
    // アイコンは、リザルト画面で大きく見せるので細かくしておく
    for (const [tex, size, detail] of [[key, icon, 1.5], [groundKey, ground, 1]] as const) {
      draw(size / 2 - 10, size / 2 - 10);
      bakeTexture(g, tex, size, size, detail);
      g.clear();
    }
  };
  // スクラップ(ナット)
  loot(TEX.scrap, TEX.scrapGround, (x, y) => {
    g.fillStyle(0xf2b532).fillPoints(hexagon(x + 10, y + 10, 9), true);
    g.fillStyle(0x7a5510).fillCircle(x + 10, y + 10, 4);
  });
  loot(TEX.ammo, TEX.ammoGround, (x, y) => {
    for (const dx of [2, 8, 14]) {
      g.fillStyle(0xd9a441).fillRect(x + dx, y + 7, 4, 11);
      g.fillStyle(0xf4e3b8).fillTriangle(x + dx, y + 7, x + dx + 4, y + 7, x + dx + 2, y + 1);
    }
  });
  // 設計図のかけら
  loot(TEX.blueprint, TEX.blueprintGround, (x, y) => {
    const at = (px: number, py: number) => new Phaser.Geom.Point(x + px, y + py);
    g.fillStyle(0x3f8fe0).fillPoints([at(2, 2), at(18, 2), at(18, 13), at(12, 18), at(2, 18)], true);
    g.lineStyle(1.5, 0xd6ebff).strokeRect(x + 5, y + 5, 7, 6).lineBetween(x + 5, y + 14, x + 11, y + 14);
  });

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
