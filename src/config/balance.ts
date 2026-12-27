/**
 * バランスに関わる数値はすべてここに集約する(コード内に直書きしない)。
 * 単位: 距離 = px、時間 = ms(明記がある場合を除く)、角度 = 度。
 */

// ---------------------------------------------------------------------------
// マップ・ワールド
// ---------------------------------------------------------------------------
export const WORLD = {
  /** 1タイルの一辺(px) */
  tileSize: 64,
} as const;

// ---------------------------------------------------------------------------
// プレイヤー
// ---------------------------------------------------------------------------
export const PLAYER = {
  hp: 100,
  /** 移動速度(px/s) */
  speed: 200,
  /** 当たり判定の半径(px) */
  radius: 14,
  /** 非戦闘この時間で自動回復開始 */
  regenDelayMs: 5000,
  /** 自動回復量(HP/s) */
  regenPerSec: 10,
  /** 倒れてからリザルト画面へ移るまでの時間 */
  deathDelayMs: 1100,
} as const;

// ---------------------------------------------------------------------------
// 操作(仮想スティック)
// ---------------------------------------------------------------------------
export const CONTROLS = {
  /** スティックの可動半径(px)。ノブがこの距離までしか離れない */
  stickRadius: 64,
  /** ノブの半径(px) */
  knobRadius: 30,
  /** この比率未満の傾きは入力なし扱い(0〜1) */
  deadzone: 0.12,
  /**
   * 左スティック: 指が可動半径を超えたらベースが指を追いかける(フローティング)。
   * 遠くまで指を動かしても入力が途切れないようにするため。
   */
  leftStickFollows: true,
  /** 右スティック: 照準方向が狂うのでベースは動かさない */
  rightStickFollows: false,
  /** 左スティックの傾き量で移動速度を変える(false なら常に全速) */
  analogMoveSpeed: true,
  /** 画面のこの比率より左をタップしたら左スティック、右なら右スティック */
  leftZoneRatio: 0.5,
  /** タップ判定: この時間以内に離す */
  tapMaxMs: 180,
  /** タップ判定: 指の移動量がこの距離以内 */
  tapMaxMove: 14,
  /** 照準線の最大長(px)。壁に当たればそこで止まる */
  aimLineLength: 420,
  /** 右スティックを離した後も照準線を残す時間 */
  aimLineLingerMs: 120,
  /** 画面下端からスティック配置目安までの余白(px)。固定表示ではなく初期ガイド用 */
  stickGuideBottomMargin: 110,
  stickGuideSideMargin: 130,
  /** リロードボタン: 画面右下からの位置(px)。右スティックの親指の内側に置く */
  reloadButtonRight: 252,
  reloadButtonBottom: 56,
  reloadButtonRadius: 32,
  /** リロードボタンの当たり判定の半径(見た目より広くして押し損ねを防ぐ) */
  reloadButtonHitRadius: 44,
} as const;

// ---------------------------------------------------------------------------
// カメラ
// ---------------------------------------------------------------------------
export const CAMERA = {
  /** 追従の補間係数(0〜1、大きいほど機敏) */
  lerp: 0.14,
  /** 照準方向へカメラを先行させる距離(px) */
  aimLead: 48,
  /** 移動方向へカメラを先行させる距離(px) */
  moveLead: 24,
  /** マップの外をここまで映す(px)。端にいても自機が親指の下に隠れないようにする */
  overscrollX: 260,
  overscrollY: 110,
} as const;

// ---------------------------------------------------------------------------
// ステルス(茂み)
// ---------------------------------------------------------------------------
export const STEALTH = {
  /** 茂み内の自機の透明度 */
  bushAlpha: 0.45,
  /** 透明化・復帰にかける時間 */
  bushFadeMs: 140,
  /** 茂みの中で発砲すると、この時間だけ敵に見える(0 なら撃っても見つからない) */
  revealOnFireMs: 700,
} as const;

// ---------------------------------------------------------------------------
// ラン
// ---------------------------------------------------------------------------
export const RAID = {
  /** 1ランの制限時間 */
  durationMs: 3 * 60 * 1000,
  /** 残りこの時間で警告 */
  warningAtMs: 30 * 1000,
  /** 残りこの秒数からは毎秒、それまでは warningBeepEverySec ごとに警告音 */
  warningEverySecondFrom: 10,
  warningBeepEverySec: 5,
  /** 脱出・時間切れからリザルト画面へ移るまで */
  endDelayMs: 1000,
} as const;

// ---------------------------------------------------------------------------
// 脱出
// ---------------------------------------------------------------------------
export const EXTRACT = {
  /** 滞在で成功までの時間 */
  holdMs: 3000,
  /** 脱出ゾーンの半径(px) */
  radius: 84,
  /** ゾーンを出た時に進み具合が減る速さ(滞在時に対する倍率) */
  decay: 1.5,
  /** 滞在開始で1回だけ湧く増援の人数 */
  waveCount: 5,
  /** 増援が湧く場所: 自機からの距離(px) */
  waveMinDist: 300,
  waveMaxDist: 470,
  /** 増援どうしの間隔(px) */
  waveSpacing: 70,
} as const;

// ---------------------------------------------------------------------------
// 物資
// ---------------------------------------------------------------------------
export interface LootTable {
  /** スクラップの量(最小〜最大)と、何個に分けて飛び出すか */
  scrap: readonly [min: number, max: number];
  scrapPieces: number;
  /** 弾薬(装弾数に対する割合)。0 なら出ない */
  ammoMags: number;
  /** 設計図のかけらが出る確率 */
  blueprintChance: number;
}

export type LootSource = 'crate' | 'milcrate' | 'grunt';

export const LOOT: Record<LootSource, LootTable> = {
  crate: { scrap: [8, 14], scrapPieces: 2, ammoMags: 1, blueprintChance: 0 },
  milcrate: { scrap: [36, 52], scrapPieces: 5, ammoMags: 1, blueprintChance: 0.6 },
  grunt: { scrap: [3, 6], scrapPieces: 1, ammoMags: 0.4, blueprintChance: 0.04 },
};

export const CRATE = {
  /** この距離(px)まで近づくと開け始める */
  openRadius: 52,
  /** 開くまでの時間 */
  openMs: { crate: 450, milcrate: 1200 },
} as const;

export const PICKUP = {
  /** 飛び散る速さ(px/s)と、飛び散っている時間 */
  popSpeed: 210,
  popMs: 260,
  /** この距離(px)まで近づくと吸い寄せられる */
  magnetRadius: 120,
  magnetSpeed: 520,
  /** 拾える距離(px) */
  collectRadius: 20,
} as const;

// ---------------------------------------------------------------------------
// 武器(§6 初期値)
// ---------------------------------------------------------------------------
export type WeaponId = 'ar_rhino' | 'smg_hornet' | 'sg_bulldog' | 'dmr_heron';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  damage: number;
  /** 1発あたりのペレット数(ショットガン用) */
  pellets: number;
  /** 連射数/秒 */
  fireRate: number;
  magazine: number;
  /** 出撃時の予備弾 */
  reserve: number;
  reloadMs: number;
  /** 1発ずつリロードする(ショットガン) */
  reloadPerShell: boolean;
  range: number;
  /** 拡散角(度): 初期→最大。弾が散る扇の全幅(照準線を中心に ±半分) */
  spreadMin: number;
  spreadMax: number;
  /** 1発ごとの拡散増加(度) */
  spreadPerShot: number;
  /** 射撃をやめた時の収束速度(度/s) */
  spreadRecovery: number;
  /** 装備中の移動速度倍率 */
  moveSpeedMul: number;
  /** 発砲で全敵に位置が知られる */
  revealsOnFire: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  ar_rhino: {
    id: 'ar_rhino',
    name: 'AR ライノ',
    damage: 12,
    pellets: 1,
    fireRate: 8,
    magazine: 30,
    reserve: 120,
    reloadMs: 1800,
    reloadPerShell: false,
    range: 550,
    spreadMin: 2,
    spreadMax: 8,
    spreadPerShot: 0.9,
    spreadRecovery: 18,
    moveSpeedMul: 1.0,
    revealsOnFire: false,
  },
  smg_hornet: {
    id: 'smg_hornet',
    name: 'SMG ホーネット',
    damage: 7,
    pellets: 1,
    fireRate: 13,
    magazine: 35,
    reserve: 175,
    reloadMs: 1500,
    reloadPerShell: false,
    range: 380,
    spreadMin: 4,
    spreadMax: 12,
    spreadPerShot: 0.8,
    spreadRecovery: 24,
    moveSpeedMul: 1.1,
    revealsOnFire: false,
  },
  sg_bulldog: {
    id: 'sg_bulldog',
    name: 'SG ブルドッグ',
    damage: 5,
    pellets: 8,
    fireRate: 1.2,
    magazine: 6,
    reserve: 30,
    reloadMs: 2500,
    reloadPerShell: true,
    range: 260,
    spreadMin: 12,
    spreadMax: 12,
    spreadPerShot: 0,
    spreadRecovery: 0,
    moveSpeedMul: 1.0,
    revealsOnFire: false,
  },
  dmr_heron: {
    id: 'dmr_heron',
    name: 'DMR ヘロン',
    damage: 45,
    pellets: 1,
    fireRate: 2,
    magazine: 10,
    reserve: 40,
    reloadMs: 2000,
    reloadPerShell: false,
    range: 800,
    spreadMin: 0.5,
    spreadMax: 0.5,
    spreadPerShot: 0,
    spreadRecovery: 0,
    moveSpeedMul: 1.0,
    revealsOnFire: true,
  },
};

/** 初期装備 */
export const DEFAULT_WEAPON: WeaponId = 'ar_rhino';

// ---------------------------------------------------------------------------
// 弾
// ---------------------------------------------------------------------------
export const BULLET = {
  /** 自機の弾速(px/s)。ほぼ即着弾だが弾道は見える速さ */
  playerSpeed: 1700,
  /** 弾の太さ(px)。敵の当たり判定に足され、大きいほど当てやすい */
  playerRadius: 5,
  /** 敵弾の太さ(px)。小さいほど避けやすい */
  enemyRadius: 2,
  /** 銃口までの距離(px)。弾道と発砲炎の描画開始位置 */
  muzzleOffset: 22,
  /** 弾道の尾の長さ(px) */
  playerTracer: 46,
  enemyTracer: 16,
} as const;

// ---------------------------------------------------------------------------
// 敵
// ---------------------------------------------------------------------------
export const GRUNT = {
  hp: 40,
  radius: 14,
  damage: 8,
  /** 射程(px) */
  range: 400,
  /** 弾速(px/s)。横移動で避けられる速さ */
  bulletSpeed: 460,
  /** 拡散角(度、扇の全幅) */
  spread: 11,
  /** 1回の連射の発数・間隔 */
  burstCount: 3,
  burstIntervalMs: 150,
  /** 連射と連射の間(この範囲でランダム) */
  burstPauseMinMs: 1000,
  burstPauseMaxMs: 1700,

  patrolSpeed: 60,
  combatSpeed: 125,
  searchSpeed: 110,
  /** 旋回速度(度/s) */
  turnRate: 420,
  /** 交戦時に保つ距離(px) */
  keepMin: 190,
  keepMax: 310,
  /** 横移動の向きを変える間隔 */
  strafeMinMs: 700,
  strafeMaxMs: 1500,
  /** 前後移動に対する横移動の強さ */
  strafeWeight: 0.6,

  /** 視界の距離(px)と角度(度、扇の全幅) */
  sightRange: 430,
  sightAngle: 130,
  /** この距離なら背後でも気づく */
  senseRange: 90,
  /** 交戦中に見失う距離 */
  loseRange: 560,
  /** 発見してから交戦に入るまで */
  reactionMs: 420,
  /** 見えなくなってから捜索に移るまで */
  loseSightMs: 500,
  /** 見失った地点を見回す時間 */
  searchLookMs: 2600,
  /** 見回す時の旋回速度(度/s) */
  searchTurnRate: 105,

  /** 巡回: 持ち場からの距離と待ち時間 */
  patrolRadius: 170,
  patrolWaitMinMs: 700,
  patrolWaitMaxMs: 2200,
  /** 経路を引き直す間隔 */
  repathMs: 500,

  /** 被弾時に押される速さ(px/s)と減衰(1秒で e^-x) */
  hitPush: 130,
  hitPushDecay: 12,
} as const;

// ---------------------------------------------------------------------------
// 撃ち味の演出(§5)
// ---------------------------------------------------------------------------
export const FEEL = {
  /** キル時に時間を止める長さ */
  hitStopKillMs: 40,

  /** 画面揺れ: 強さ(px)と長さ */
  shakeFire: { px: 1.4, ms: 60 },
  shakeKill: { px: 5, ms: 130 },
  shakeHurt: { px: 9, ms: 190 },
  shakeDeath: { px: 14, ms: 420 },

  /** 自機の銃の跳ね(px)と戻る速さ(1秒で e^-x) */
  gunKick: 4,
  gunKickDecay: 22,

  muzzleFlashMs: 45,
  hitFlashMs: 55,
  hitMarkerMs: 170,
  killMarkerMs: 420,
  damageTextMs: 520,
  damageTextRise: 34,

  /** 倒した敵の吹き飛び */
  corpseDistance: 95,
  corpseSpin: 300,
  corpseMs: 420,

  /** 残り時間の警告で画面の縁が点滅する濃さと、1往復の時間 */
  warningAlpha: 0.5,
  warningPulseMs: 900,

  /** 弾痕 */
  bulletHoleMs: 4000,
  bulletHoleMax: 48,

  /** 粒子の数 */
  wallSparks: 5,
  bloodSparks: 5,
  killSparks: 18,

  /** 被弾時の赤い縁 */
  hurtFlashAlpha: 0.45,
  hurtFlashMs: 320,
} as const;

// ---------------------------------------------------------------------------
// 効果音の音量
// ---------------------------------------------------------------------------
export const SOUND = {
  shotAr: 0.5,
  shotEnemy: 0.42,
  hit: 0.5,
  kill: 0.75,
  wall: 0.16,
  hurt: 0.6,
  reloadStart: 0.4,
  reloadEnd: 0.5,
  empty: 0.35,
  crateOpen: 0.55,
  pickup: 0.3,
  warning: 0.5,
  alarm: 0.55,
  extractTick: 0.5,
  extracted: 0.7,
  timeUp: 0.6,
  heartbeat: 0.8,
  count: 0.25,
  /** この距離(px)で敵の銃声が聞こえなくなる */
  hearRange: 900,
  /** 連射が単調にならないよう音程をばらつかせる幅(セント) */
  detune: 90,
} as const;
