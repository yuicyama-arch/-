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

/** 茂みの株の並べ方(見た目だけ。隠れられる範囲はタイルのまま) */
export const PLANTS = {
  /** 株の大きさ(1 で約64px)。はみ出しすぎると、隠れられる範囲と見た目がずれる */
  scale: [1, 1.14],
  /** タイルの中心からずらす幅(px)と、傾ける角度(度) */
  jitter: 5,
  tiltDeg: 24,
  /** 株と株の間に置く、奥の株の濃さ。薄いほど、下草の暗さになじむ */
  backAlpha: 0.6,
  /** 株の間にシダを足す割合 */
  fern: 0.4,
} as const;

// ---------------------------------------------------------------------------
// 描画の細かさ
// ---------------------------------------------------------------------------
export const RENDER = {
  /** 見た目の 1px を、最大で何画素で描くか。これ以上は細かくしても見分けがつかず、重くなるだけ */
  maxResolution: 3,
  /** 落とす時の段階。粗すぎると絵がざらつくので、1.5倍より下げない */
  steps: [3, 2, 1.5],
  /** この時間に描いたフレームの過半数が slowFrameMs(50fps)より遅ければ、細かさを1段落とす */
  sampleMs: 2000,
  slowFrameMs: 20,
  /** 落とした後の1フレームの時間がこの倍率まで縮まなければ、効果なしとして元に戻す */
  worthRatio: 0.9,
  /** 落とした後、fastFrameMs より速い状態がこの時間続けば、1段戻してみる */
  raiseAfterMs: 10000,
  fastFrameMs: 17.5,
  /** これより長い途切れは、描画の重さとは関係ないので数えない */
  ignoreFrameMs: 250,
} as const;

// ---------------------------------------------------------------------------
// プレイヤー
// ---------------------------------------------------------------------------
export const PLAYER = {
  hp: 100,
  /** 移動速度(px/s) */
  speed: 200,
  /** ほかのキャラと押し合う時の半径(px)。弾は RIGS の hit、壁は WALL_BODY で判定する */
  radius: 14,
  /** 最後に被弾してからこの時間で自動回復開始。撃っても中断しない */
  regenDelayMs: 4000,
  /** 自動回復量(HP/s) */
  regenPerSec: 20,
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
   * 離すと撃つ武器の、右スティックの中心の円(可動半径に対する比率)。画面にも輪で出す。
   * 円から出さずに離すとオートエイム、一度出してから戻して離すと、撃つのをやめる
   */
  releaseCenter: 0.4,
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
  tapMaxMs: 220,
  /** タップ判定: 指の移動量がこの距離以内 */
  tapMaxMove: 14,
  /** タップ射撃: 次の弾を撃てるまで待つ上限。過ぎたら取り消す */
  tapFireTimeoutMs: 900,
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
  /** リロードボタンの当たり判定を、見た目よりどれだけ広げるか(px)。押し損ねを防ぐ */
  reloadButtonHitMargin: 12,
  /** 配置設定で変えられる、スティックとボタンの大きさ(倍率) */
  sizeMin: 0.6,
  sizeMax: 1.4,
  sizeStep: 0.1,
  /** 配置設定で、ボタンの上端がこれより上に来ないようにする(px)。体力や地図と重ねない */
  layoutTopMargin: 100,
} as const;

// ---------------------------------------------------------------------------
// カメラ
// ---------------------------------------------------------------------------
export const CAMERA = {
  /** 追従の補間係数(0〜1、大きいほど機敏) */
  lerp: 0.14,
  /** 移動方向へカメラを先行させる距離(px)。照準では動かさない(狙っている間に画面が動くと狙いにくい) */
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
  bushAlpha: 0.62,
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
  /** 増援が湧く場所: 踏んだ時に出る2組の、自機からの距離(px)の [最小, 最大] */
  waveNear: [280, 400],
  waveFar: [480, 640],
  /** 続きの組は、持っている武器の射程に対するこの割合の距離に湧く */
  waveInRange: [0.75, 1],
  /** 増援どうしの間隔(px) */
  waveSpacing: 120,
  /** 続きの組(LEVELS.wave.later)が湧く間隔。初めてゾーンに入った時から数え、途中で出ても止めない */
  waveEveryMs: 3000,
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

export type LootSource = 'crate' | 'milcrate' | EnemyKind;

export const LOOT: Record<LootSource, LootTable> = {
  crate: { scrap: [8, 14], scrapPieces: 2, ammoMags: 1, blueprintChance: 0 },
  milcrate: { scrap: [36, 52], scrapPieces: 5, ammoMags: 1, blueprintChance: 0.6 },
  grunt: { scrap: [3, 6], scrapPieces: 1, ammoMags: 0.4, blueprintChance: 0.04 },
  rusher: { scrap: [4, 8], scrapPieces: 1, ammoMags: 0.4, blueprintChance: 0.06 },
  marksman: { scrap: [6, 10], scrapPieces: 2, ammoMags: 0.4, blueprintChance: 0.1 },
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
  /** 1Lvごとに増える威力(元の値に対する割合) */
  damagePerLevel: number;
  /** 1発あたりのペレット数(ショットガン用) */
  pellets: number;
  /** 連射数/秒 */
  fireRate: number;
  /** 1Lvごとに縮む、撃つ間隔(元の値に対する割合) */
  fireIntervalPerLevel: number;
  magazine: number;
  /** 出撃時の予備弾 */
  reserve: number;
  reloadMs: number;
  /** 1発ずつ込める(ショットガン)。reloadMs は空から満タンまでの時間で、中断してもそれまでに込めた分は残る */
  reloadPerShell: boolean;
  range: number;
  /** 弾速(px/s)。ほぼ即着弾だが弾道は見える速さ */
  bulletSpeed: number;
  /** 1Lvごとに増える弾速(元の値に対する割合) */
  bulletSpeedPerLevel: number;
  /** 拡散角(度): 初期→最大。弾が散る扇の全幅(照準線を中心に ±半分) */
  spreadMin: number;
  spreadMax: number;
  /** 1発ごとの拡散増加(度) */
  spreadPerShot: number;
  /** 射撃をやめた時の収束速度(度/s) */
  spreadRecovery: number;
  /** 装備中の移動速度倍率 */
  moveSpeedMul: number;
  /** 銃声が聞こえる範囲(px)。中にいる敵は、最後に聞こえた所へ向かってくる。大きさの順は実銃の音に合わせる(DMR > AR > SG > SMG) */
  noiseRange: number;
  /** 弾が敵を貫通する(壁では止まる) */
  pierces: boolean;
  /** 狙い撃ちでもオートエイムでも、指を置いている間は撃たず、離すと1発撃つ */
  fireOnRelease: boolean;
  /** ため切るまでの時間(0 ならためない) */
  chargeMs: number;
  /** 威力(倍率)を [ためなし, ため切り] で表す。途中までためた時は、その割合だけ間を埋める */
  power: { still: readonly [number, number]; moving: readonly [number, number] };
  /** オートエイムのぶれ(度、±)。角度なので、遠い敵ほど外れやすくなる */
  tapError: number;
  /** 肩から銃口までの距離(px)。見た目の銃の長さと弾道の描き始め */
  barrel: number;
  /** 発砲時の銃の跳ね(px) */
  kick: number;
  /** 発砲炎の大きさ(倍率) */
  flash: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  ar_rhino: {
    id: 'ar_rhino',
    name: 'AR ライノ',
    damage: 12,
    damagePerLevel: 0.08,
    pellets: 1,
    fireRate: 8,
    fireIntervalPerLevel: 0,
    magazine: 30,
    reserve: 120,
    reloadMs: 1800,
    reloadPerShell: false,
    range: 550,
    bulletSpeed: 1700,
    bulletSpeedPerLevel: 0.03,
    spreadMin: 2,
    spreadMax: 8,
    spreadPerShot: 0.9,
    spreadRecovery: 18,
    moveSpeedMul: 1.0,
    noiseRange: 600,
    pierces: false,
    tapError: 15,
    fireOnRelease: false,
    chargeMs: 0,
    power: { still: [1, 1], moving: [1, 1] },
    barrel: 56,
    kick: 4,
    flash: 1,
  },
  smg_hornet: {
    id: 'smg_hornet',
    name: 'SMG ホーネット',
    damage: 7,
    damagePerLevel: 0.08,
    pellets: 1,
    fireRate: 13,
    fireIntervalPerLevel: 0,
    magazine: 35,
    reserve: 175,
    reloadMs: 1500,
    reloadPerShell: false,
    range: 380,
    bulletSpeed: 2500,
    bulletSpeedPerLevel: 0.03,
    spreadMin: 4,
    spreadMax: 12,
    spreadPerShot: 0.8,
    spreadRecovery: 24,
    moveSpeedMul: 1.1,
    noiseRange: 400,
    pierces: false,
    tapError: 15,
    fireOnRelease: false,
    chargeMs: 0,
    power: { still: [1, 1], moving: [1, 1] },
    barrel: 46,
    kick: 3,
    flash: 0.85,
  },
  sg_bulldog: {
    id: 'sg_bulldog',
    name: 'SG ブルドッグ',
    damage: 5,
    damagePerLevel: 0.08,
    pellets: 8,
    fireRate: 1.2,
    fireIntervalPerLevel: 0.03,
    magazine: 6,
    reserve: 30,
    reloadMs: 2500,
    reloadPerShell: true,
    range: 260,
    bulletSpeed: 1700,
    bulletSpeedPerLevel: 0.03,
    spreadMin: 12,
    spreadMax: 12,
    spreadPerShot: 0,
    spreadRecovery: 0,
    moveSpeedMul: 1.0,
    noiseRange: 500,
    pierces: false,
    tapError: 14,
    fireOnRelease: true,
    chargeMs: 0,
    power: { still: [1, 1], moving: [1, 1] },
    barrel: 54,
    kick: 9,
    flash: 1.7,
  },
  dmr_heron: {
    id: 'dmr_heron',
    name: 'DMR ヘロン',
    damage: 45,
    // 移動中のため切り(75%)でも、最大レベルでラッシャー(HP 60)を1発で倒せる伸び
    damagePerLevel: 0.087,
    pellets: 1,
    fireRate: 1.5,
    fireIntervalPerLevel: 0,
    magazine: 10,
    reserve: 40,
    reloadMs: 2000,
    reloadPerShell: false,
    range: 800,
    bulletSpeed: 3000,
    // もともと十分に速く、強くなりすぎるので伸ばさない
    bulletSpeedPerLevel: 0,
    spreadMin: 0.5,
    spreadMax: 0.5,
    spreadPerShot: 0,
    spreadRecovery: 0,
    moveSpeedMul: 1.0,
    noiseRange: 700,
    pierces: true,
    tapError: 15,
    fireOnRelease: true,
    chargeMs: 200,
    power: { still: [0.75, 1], moving: [0.5, 0.75] },
    barrel: 66,
    kick: 8,
    flash: 1.45,
  },
};

/** 初期装備 */
export const DEFAULT_WEAPON: WeaponId = 'ar_rhino';

// ---------------------------------------------------------------------------
// 武器の解放と強化(§9)
// ---------------------------------------------------------------------------
export const META = {
  /** 武器1つの解放に使う設計図のかけら */
  unlockBlueprints: 5,
  /** Lv1→2、2→3、… の強化に使うスクラップ。段数がそのまま最大レベルを決める */
  upgradeCosts: [40, 60, 80, 110, 140, 170, 200, 240, 280],
  /** 1Lvごとに減る拡散とリロード時間(元の値に対する割合)。威力と弾速の伸びは武器ごとに決める */
  spreadPerLevel: 0.03,
  reloadPerLevel: 0.01,
} as const;

// ---------------------------------------------------------------------------
// 弾
// ---------------------------------------------------------------------------
export const BULLET = {
  /** 弾の太さ(px)。敵の当たり判定に足され、大きいほど当てやすい */
  playerRadius: 5,
  /** 敵弾の太さ(px)。小さいほど避けやすい */
  enemyRadius: 2,
  /** 弾道の尾の長さ(px) */
  playerTracer: 46,
  enemyTracer: 16,
  sniperTracer: 110,
} as const;

// ---------------------------------------------------------------------------
// 敵
// ---------------------------------------------------------------------------
export type EnemyKind = 'grunt' | 'rusher' | 'marksman';

/**
 * キャラの絵の組み立て(px)。絵は右向き。shoulder(肩)・hip(腰)・scarf(首)は当たり判定の中心から見た位置、
 * neck は頭が回る軸、muzzle は肩から見た銃口、boreTilt は腕の絵の中で銃身が下を向いている角度(度)、thigh と shin は太ももとすねの長さ、armSway は走る時に腕を振る角度(度)。
 * 自機の銃口の x は、武器の barrel を使う。
 * tip は、狙いの線から外れた所にある武器の先(体の中心から見た位置)。
 * hit は弾の当たり判定。head は首から、torso は体の中心から、arm は肩から見た位置で、[始点 x, y, 終点 x, y, 太さ(半径)]
 */
export const RIGS = {
  player: {
    shoulder: { x: -6, y: -3 }, muzzle: { x: 56, y: -1 }, boreTilt: 0, neck: { x: 3, y: -12.3 }, hip: { x: -4.7, y: 12.3 }, thigh: 12.8, shin: 12.5, armSway: 0, scarf: { x: -5.3, y: -12.7 },
    hit: {
      head: [{ x: 3.5, y: -2, r: 8 }],
      torso: [[-4, -4, 1, -2, 8], [-4, 8, -3, 10, 7]],
      arm: [[0, 0, 4, 9, 4], [4, 9, 17, 4, 4], [17, 4, 22, 4, 3], [31, 3, 37, 2, 3]],
    },
  },
  grunt: {
    shoulder: { x: 0.5, y: 0 }, muzzle: { x: 40, y: -3.4 }, boreTilt: 7, neck: { x: 2.7, y: -11.8 }, hip: { x: -3, y: 15 }, thigh: 13.5, shin: 13.1, armSway: 0,
    hit: {
      head: [{ x: 1.5, y: -1, r: 7.5 }],
      torso: [[-5, -3, 2, 1, 8], [-5, 11, -4, 14, 7.5]],
      arm: [[4, -1, 13, 6, 4.5], [13, 6, 21, 0, 3.5], [21, 0, 26, -3, 2.5]],
    },
  },
  rusher: {
    shoulder: { x: -1.2, y: -1.7 }, muzzle: { x: 40, y: 0 }, boreTilt: 0, tip: { x: 49, y: -33 }, neck: { x: 2.7, y: -13.7 }, hip: { x: -3, y: 13.3 }, thigh: 13.5, shin: 12.5, armSway: 9,
    hit: {
      head: [{ x: 2, y: -0.5, r: 7.5 }],
      torso: [[-6, -4, 2, 0, 8.5], [-6, 10, -5, 13, 8]],
      arm: [[5, -1, 14, 6, 4.5], [14, 6, 25, 4, 3.5], [10, -4, 25, -1, 3], [25, 0, 29, -1, 3]],
    },
  },
  marksman: {
    shoulder: { x: -1.2, y: 0.9 }, muzzle: { x: 63, y: -4.9 }, boreTilt: 0, neck: { x: 2, y: -12 }, hip: { x: -3, y: 15.7 }, thigh: 13.5, shin: 13.1, armSway: 0,
    hit: {
      head: [{ x: 1.5, y: 0, r: 7.5 }],
      torso: [[-5, -2, 1, 2, 8], [-5, 12, -4, 15, 7.5]],
      arm: [[5, -1, 14, 6, 4.5], [14, 6, 23, 0, 3.5], [23, 0, 28, -3, 2.5]],
    },
  },
} as const;

/** 弾の当たり判定。形は RIGS の hit と脚の骨組みで決まり、動く絵にそのまま重なる */
export const HIT = {
  /** 頭に当たった時のダメージの倍率(ヘッドショット)。自分で狙って撃った弾だけ。オートエイムと敵の弾は胴と同じ */
  headDamage: 1.5,
  /** 腕・手・脚・足に当たった時のダメージの倍率。胴は 1 倍 */
  limbDamage: 0.8,
  /** 敵の弾が自機に当たった時の倍率。判定が全身に広がって当たりやすくなった分の埋め合わせ */
  bulletToPlayer: 0.8,
  /** 太もも・すね・足の太さ(半径px)と、足首から足の両端(かかと・つま先)までの長さ */
  thighRadius: 4.5,
  shinRadius: 4,
  bootRadius: 3,
  heel: 2,
  toe: 8,
  sole: 1.5,
} as const;

/**
 * 壁に対する体の大きさ(体の中心から、横・上・下へ px)。
 * 下は靴の底まで。上は1マス(64px)の通路を通れるように頭の途中までにし、頭は奥の壁の手前の面に少し重なる
 */
export const WALL_BODY = { half: 16, up: 16, down: 39 } as const;

export type RigKind = keyof typeof RIGS;

/** 走る・歩く動き */
export const GAIT = {
  /** これより遅ければ止まっているとみなす速さと、全力で走る形になる速さ(px/s) */
  minSpeed: 8,
  runSpeed: 200,
  /** 左右の足が1歩ずつ出る間に進む距離(px)。歩きと走り */
  walkCycle: 44,
  runCycle: 86,
  /** 走りの足の振り幅(px)と、歩きでの割合、上下に進む時の割合 */
  reach: 14,
  walkStride: 0.5,
  runStride: 1,
  verticalStride: 0.65,
  /** 1周期のうち、足が地面についている割合 */
  stance: 0.42,
  /** 足を持ち上げる高さ(px)、蹴る時にかかとが上がる角度と着地前につま先が上がる角度(度) */
  lift: 8,
  heelUp: 50,
  toeUp: 18,
  /** 足首からつま先までの長さ(px) */
  toeLength: 9,
  /** 腰から足首までの高さ(px)。小さいほど膝が曲がる */
  hipHeight: 20.5,
  /** 止まっている時の、前後の足の位置(px) */
  restFront: 8,
  restBack: -8,
  /** 体の上下(px)と、進む方向へ傾く角度(度) */
  bob: 1.3,
  lean: 9,
  /** 止まっている時の息の大きさ(px)と周期 */
  breath: 0.5,
  breathMs: 2400,
  /** 走り始めと止まる時のなめらかさ(小さいほど素早い) */
  easeMs: 70,
  /** 真上を狙う時に背中を反らす角度と、真下を狙う時に前へかがむ角度(度)。腰を軸に、頭と肩も一緒に動く */
  bendUp: 20,
  bendDown: 28,
  /** その時に、腰を前へ出す・後ろへ引く長さと、膝を曲げて腰を落とす長さ(px) */
  hipForward: 4,
  hipBack: 3.5,
  crouch: 2.5,
  /** 上を狙う時に、銃が顔に重ならないよう腕を前へ出す長さ(px) */
  armForward: 5,
  /** 上半身が、腕の動きについてくるなめらかさ(小さいほど素早い) */
  bendMs: 70,
  /** 狙う高さに合わせて頭を傾ける割合と、胴に対する上・下への限界(度) */
  headFollow: 0.85,
  headUp: 48,
  headDown: 38,
  /** 反動で肩が下がる長さの上限(px)。大きいと、腕が胴から外れて見える */
  shoulderGive: 2,
  /** 狙っていない時に、銃の向きが変わるなめらかさ(小さいほど素早い) */
  turnMs: 45,
  /** スカーフの向きが変わる幅(度。大きいと首から離れて見える)となびく遅れ、はためく周期と角度(度) */
  scarfSwing: 24,
  scarfEaseMs: 140,
  flutterMs: 420,
  flutterIdle: 2,
  flutterRun: 7,
} as const;

export interface EnemyDef {
  hp: number;
  /** ほかのキャラと押し合う時の半径(px) */
  radius: number;
  patrolSpeed: number;
  combatSpeed: number;
  searchSpeed: number;
  /** 旋回速度(度/s) */
  turnRate: number;
  /** 視界の距離(px)と角度(度、扇の全幅) */
  sightRange: number;
  sightAngle: number;
  /** 交戦中に見失う距離 */
  loseRange: number;
  /** 発見してから交戦に入るまで */
  reactionMs: number;
  /** 巡回する範囲(持ち場からの距離 px) */
  patrolRadius: number;
  /** 被弾時に押される速さ(px/s) */
  hitPush: number;
  /** 相手の画面に映っている時だけ、気づいて撃つ。見えない所から一方的に撃たれるのを防ぐ */
  fair: boolean;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  grunt: {
    hp: 40,
    radius: 14,
    patrolSpeed: 60,
    combatSpeed: 95,
    searchSpeed: 95,
    turnRate: 420,
    sightRange: 430,
    sightAngle: 130,
    loseRange: 560,
    reactionMs: 420,
    patrolRadius: 170,
    hitPush: 130,
    fair: true,
  },
  rusher: {
    hp: 60,
    radius: 16,
    patrolSpeed: 75,
    combatSpeed: 225,
    searchSpeed: 170,
    turnRate: 720,
    sightRange: 430,
    sightAngle: 130,
    loseRange: 600,
    reactionMs: 500,
    patrolRadius: 170,
    hitPush: 90,
    fair: true,
  },
  marksman: {
    hp: 30,
    radius: 13,
    patrolSpeed: 45,
    combatSpeed: 90,
    searchSpeed: 80,
    turnRate: 300,
    sightRange: 690,
    sightAngle: 150,
    loseRange: 780,
    reactionMs: 450,
    patrolRadius: 60,
    hitPush: 150,
    fair: false,
  },
};

/** 敵の種類によらない行動 */
export const ENEMY_AI = {
  /** この距離なら背後でも気づく */
  senseRange: 90,
  /**
   * 画面に映っている時だけ気づいて撃つ敵(EnemyDef.fair)の決まり。画面の縁から screenInset(px)より内側にいれば、映っているとみなす。
   * screenNear(px)までは、映らなくても近づかない
   */
  screenInset: 24,
  screenNear: 120,
  /** 茂みに隠れた相手に気づく距離(skills.hunt)。探している時と交戦中だけ */
  huntRange: 110,
  /** HP がこの割合より少ない相手を、弱っているとみなす(skills.press) */
  weakHp: 0.6,
  /**
   * 避ける(skills.dodge): 照準線がこの幅(px)より近くを dodgeReactMs 続けて通ると、横へ dodgeMs だけ動く。
   * 次に避けるまでの間は dodgeRestMs。いつも避けると当てられなくなるので、必ず隙を作る
   */
  dodgeWidth: 34,
  dodgeReactMs: 120,
  dodgeMs: 240,
  dodgeRestMs: 500,
  /** 見えなくなってから捜索に移るまで */
  loseSightMs: 500,
  /** 見失った地点を見回す時間と旋回速度(度/s) */
  searchLookMs: 2600,
  searchTurnRate: 105,
  /** 巡回の合間に立ち止まる時間 */
  patrolWaitMinMs: 700,
  patrolWaitMaxMs: 2200,
  /** 経路を引き直す間隔 */
  repathMs: 500,
  /** 被弾で押された勢いの減衰(1秒で e^-x) */
  hitPushDecay: 12,
} as const;

/** グラント: 距離を保って撃つ */
export const GRUNT = {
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
  /** 交戦時に保つ距離(px) */
  keepMin: 190,
  keepMax: 310,
  /** 画面の縁の近くで、下がるのをやめる幅(px)。縁で行ったり来たりするのを防ぐ */
  screenSlack: 50,
  /** 画面の外にいる時に、映る所まで出てくる速さ(px/s) */
  screenSpeed: 170,
  /** 横移動の向きを変える間隔と、前後移動に対する強さ */
  strafeMinMs: 700,
  strafeMaxMs: 1500,
  strafeWeight: 0.6,

  /** 先読み(skills.lead): 弾が届くまでに動く分を、1発ごとにこの割合の間で見越す。1 で、まっすぐ動き続ける相手に当たる */
  leadMin: 0,
  leadMax: 0.8,
  /** 連射を散らす(skills.sharp): 最初の1発から最後の1発までの割合。止まっても動き続けても、どれかが当たる */
  sharpMin: 0.1,
  sharpMax: 1.1,
  /** 相手の速さをこの時間でならして読む(先読みする動きのすべて)。細かく左右に避ける相手を先読みしすぎて外すのを防ぐ */
  leadSmoothMs: 250,

  /** 回り込み(skills.flank): 相手との距離(px)をこの範囲に保ち、1回にこの角度(度)ずつ周りを進む。速さは px/s */
  flankNear: 280,
  flankFar: 380,
  flankStep: 40,
  flankSpeed: 180,
  /** 仲間とこの角度(度)以上離れたら、回り込みを終えて撃ち合う */
  flankDoneAngle: 75,
  /** 目指す場所を選び直す間隔 */
  flankRetargetMs: 700,
  /** 1回の交戦で回り込みに使う時間の上限。長く歩くほど、撃つ敵が減って楽になってしまう */
  flankMaxMs: 2500,

  /** 壁に隠れる(skills.cover): 連射の後に、近くの隠れ場所を探す範囲(タイル)と、移動の速さ(px/s) */
  coverTiles: 2,
  coverSpeed: 125,
  /** 隠れに行ってから出てくるまでの上限。次に撃つ時が来れば、それより早く出る。長いと待たされてテンポが崩れる */
  coverMs: 700,
  /** 壁から出て撃つまでの、最低限の間(攻撃の間隔の倍率も掛かる) */
  peekMs: 400,

  /** 畳みかける(skills.press): 相手がリロード中か弱っている間は、連射の合間の休みがこの倍率になる */
  pressPauseMul: 0.3,
  /** 弱って逃げた相手を追う速さ(px/s)と、見失ってから追い続ける時間。隠れて全回復されるのを防ぐ */
  pressSpeed: 180,
  pressChaseMs: 5000,

  /** 間合いを取る(skills.spacing): 保つ距離(px)。遠いほど、相手の狙いのぶれが大きくなる */
  spacingMin: 290,
  spacingMax: 375,

  /** 撃ち合いの最中の身のこなし(skills.dodge): 横移動の速さの倍率と、向きを変える間隔の倍率 */
  dodgeStrafeMul: 1.35,
  dodgeSwitchMul: 0.45,
  /** 照準線を避けて跳ぶ速さ(px/s) */
  dodgeSpeed: 235,

  /** 茂みに撃ち込む(skills.hunt): 逃げ込まれてから撃ち続ける時間と、ばらつきの倍率 */
  blindFireMs: 1800,
  blindSpreadMul: 2.2,
} as const;

/** ラッシャー: 突進して殴る */
export const RUSHER = {
  damage: 20,
  /** 体の縁からこの距離(px)に入ったら振りかぶる */
  reach: 16,
  /** 振りかぶりの時間。この間に離れれば避けられる */
  windupMs: 260,
  /** 振りかぶり中に踏み込む速さ(px/s)。向きは振りかぶった時点で固定 */
  lungeSpeed: 120,
  /** 振り終わりに当たる距離の余裕(px) */
  hitSlack: 14,
  /** 殴った後に立ち止まる時間。反撃の隙 */
  recoverMs: 750,

  /** 左右に振れて近づく(skills.weave): 振れる角度(度)と1往復の時間。この距離(px)より近ければまっすぐ来る */
  weaveAngle: 42,
  weaveMs: 800,
  weaveUntil: 110,

  /** 畳みかける(skills.press): 相手がリロード中か弱っている間の、走る速さの倍率 */
  pressSpeedMul: 1.35,

  /** 照準線を避けて跳ぶ速さ(px/s)。走る速さに足す */
  dodgeSpeed: 280,

  /** 先回り(skills.intercept): 相手が動く先を、この時間分まで読む */
  interceptMs: 450,
} as const;

/** マークスマン: 予告線を出してから狙撃する */
export const MARKSMAN = {
  damage: 75,
  range: 700,
  bulletSpeed: 1500,
  /** 予告線を出してから撃つまで */
  aimMs: 1200,
  /** 撃つ直前のこの時間は狙いを固定する。ここで動けば避けられる */
  lockMs: 260,
  /** 次に狙い始めるまで */
  cooldownMs: 1500,
  /** 予告中に見失っても、この時間までは狙い続ける */
  holdUnseenMs: 350,
  /** この距離(px)より近づかれたら下がる */
  keepMin: 240,

  /** 撃つたびに移る(skills.relocate): 持ち場から離れる上限と、1回に動く最低限の距離(px)、速さ(px/s) */
  relocateRadius: 180,
  relocateMin: 70,
  relocateSpeed: 200,

  /** 動く先を狙う(skills.predict): 弾が届くまでに動く分のうち、見越す割合。まっすぐ走り続けると当たり、向きを変えれば避けられる */
  predict: 0.9,
  /** 動く先を狙う割合。残りは今いる所を狙う。どちらかは予告線を見ればわかる */
  predictChance: 0.6,
} as const;

// ---------------------------------------------------------------------------
// 1ランごとの配置(候補地は src/data/map01.json)
// ---------------------------------------------------------------------------
export type SpotArea = 'center' | 'outer' | 'sniper';

/**
 * 敵が覚える動き。
 * グラント — lead: 動く先を読んで撃つ / flank: 1体が回り込み、居場所を伝え合う / cover: 撃つ合間に壁へ隠れる /
 *   spacing: 狙われにくい遠めの距離を保つ / sharp: 1回の連射を、今いる所から動く先まで散らす / pincer: 2体で両側から挟む
 * ラッシャー — weave: 左右に振れて突進する / intercept: 逃げる先へ先回りする
 * マークスマン — relocate: 撃つたびに場所を変える / predict: 動く先を狙う
 * グラントとラッシャー — dodge: 照準線を向けられると横へ避ける / press: 相手のリロード中や弱っている時に、畳みかけて追い込む
 * 全員 — hunt: 茂みに隠れても近ければ気づく(グラントは、逃げ込んだ茂みに撃ち込む)
 */
export type EnemySkill = 'lead' | 'flank' | 'hunt' | 'cover' | 'press' | 'spacing' | 'sharp' | 'weave' | 'dodge' | 'predict' | 'pincer' | 'relocate' | 'intercept';

/** レベルで変わる敵の強さ。balance.ts の値に掛ける倍率 */
export type ThreatScale = 'reaction' | 'interval' | 'speed' | 'bulletSpeed' | 'damage' | 'spread' | 'aim' | 'burst';

/** 敵1体と、その敵が出始めるレベル。以降のレベルには必ず出る */
export type EnemyEntry = readonly [kind: EnemyKind, fromLevel: number];

/** 1体ずつの組 */
const alone = (area: SpotArea, entries: readonly EnemyEntry[]) => entries.map((e) => ({ area, members: [e] }));

/** レベル制。脱出に成功するたびに1つ上がり、失敗しても下がらない */
export const LEVELS: {
  readonly max: number;
  readonly squads: readonly { readonly area: SpotArea; readonly members: readonly EnemyEntry[] }[];
  readonly wave: { readonly near: readonly EnemyEntry[]; readonly far: readonly EnemyEntry[]; readonly later: readonly (readonly EnemyEntry[])[] };
  readonly skills: Readonly<Record<EnemySkill, number>>;
  readonly scaleAt: readonly [easy: number, normal: number, hard: number];
  readonly scale: Readonly<Record<ThreatScale, readonly [easy: number, normal: number, hard: number]>>;
  readonly scrap: { readonly baseUntil: number; readonly perLevel: number };
  readonly fromOldRuns: readonly { readonly runs: number; readonly level: number }[];
} = {
  max: 30,
  /**
   * 敵の編成。固まりは3体まで。1体だけの組は、マップの候補地ではなく、area の中の空いた床に散らばらせる。
   * 中央ほど敵が多く、突進役も混ざる
   */
  squads: [
    { area: 'center', members: [['grunt', 1], ['grunt', 1], ['rusher', 3]] },
    { area: 'center', members: [['grunt', 1], ['grunt', 1], ['rusher', 8]] },
    ...alone('center', [['grunt', 1], ['grunt', 1], ['grunt', 1], ['rusher', 1], ['rusher', 5], ['grunt', 12], ['grunt', 20], ['grunt', 20], ['rusher', 22], ['grunt', 24]]),
    { area: 'outer', members: [['grunt', 1], ['grunt', 1], ['grunt', 4]] },
    { area: 'outer', members: [['grunt', 1], ['grunt', 1]] },
    ...alone('outer', [['grunt', 1], ['grunt', 1], ['grunt', 9], ['rusher', 10], ['rusher', 14], ['rusher', 25], ['grunt', 28]]),
    { area: 'sniper', members: [['marksman', 1]] },
    { area: 'sniper', members: [['marksman', 6]] },
    { area: 'sniper', members: [['marksman', 11]] },
    { area: 'sniper', members: [['marksman', 17]] },
  ],
  /**
   * 増援。near と far は、ゾーンを踏んだ時に、近い所と遠い所へ同時に湧く。
   * later はその後、1組ずつ EXTRACT.waveEveryMs おきに、自機の射程の中へ湧く
   */
  wave: {
    near: [['grunt', 1], ['rusher', 1], ['grunt', 1], ['grunt', 2], ['rusher', 7], ['grunt', 13]],
    far: [['rusher', 19], ['grunt', 26], ['grunt', 26], ['grunt', 26], ['grunt', 26], ['rusher', 26]],
    later: [
      [['grunt', 26], ['rusher', 26]],
      [['grunt', 28], ['rusher', 28]],
      [['grunt', 30], ['rusher', 30]],
    ],
  },
  /** 動きを覚えるレベル。以降のレベルでは必ず使う */
  skills: { lead: 5, flank: 9, hunt: 13, cover: 15, weave: 17, relocate: 19, dodge: 20, predict: 21, press: 23, pincer: 25, intercept: 26, spacing: 27, sharp: 28 },
  /**
   * 敵の強さの倍率を、scaleAt の3つのレベルで決める。間のレベルは、まっすぐつなぐ。
   * 体力は変えない(武器を強化した分だけ早く倒せるように)。ダメージは最初のレベルだけ下げ、1倍より上げない。
   * 高いレベルの難しさは、数やダメージではなく動きの賢さ(skills)で出す。
   * 殴る前の振りかぶりと、狙撃の狙いを固定してから撃つまでの時間は、避けるための合図なので変えない
   */
  scaleAt: [1, 16, 30],
  scale: {
    /** 発見してから交戦に入るまでの時間 */
    reaction: [2, 0.8, 0.5],
    /** 攻撃と攻撃の間の時間 */
    interval: [1.8, 0.8, 0.6],
    /** 移動の速さ */
    speed: [0.4, 1, 1.1],
    bulletSpeed: [0.6, 1, 1.15],
    damage: [0.4, 1, 1],
    /** 弾のばらつき */
    spread: [1.4, 1, 0.8],
    /** 狙撃の予告線を出してから撃つまで */
    aim: [1.25, 1, 0.85],
    /** グラントが1回に続けて撃つ発数 */
    burst: [0.67, 1, 1.67],
  },
  /** 箱と敵から出るスクラップの倍率。baseUntil のレベルまでは 1倍で、その先は1レベルごとに perLevel ずつ増える */
  scrap: { baseUntil: 4, perLevel: 0.1 },
  /** レベル制の前のセーブ: 通算のラン回数がこれ以上なら、このレベルから始める(前の危険度に近い強さ) */
  fromOldRuns: [
    { runs: 28, level: 16 },
    { runs: 16, level: 14 },
    { runs: 8, level: 8 },
    { runs: 3, level: 4 },
  ],
};

/** 初回チュートリアル(場所は map01.json の tutorial) */
export const TUTORIAL = {
  enemies: ['grunt'] satisfies EnemyKind[] as readonly EnemyKind[],
  wave: ['grunt', 'grunt'] satisfies EnemyKind[] as readonly EnemyKind[],
  /** この距離(px)動いたら、移動の案内を終える */
  movePx: 100,
  /** 受けるダメージの倍率 */
  damageTaken: 0.5,
  /** 初めて終えた時のスクラップ。最初の強化がすぐできる量 */
  reward: 40,
  /** 行き先を示す矢印: 自機からの距離(px)と、これより近い相手には出さない距離 */
  arrowOffset: 52,
  arrowHideWithin: 110,
} as const;

export const SETUP = {
  /** 開始位置と脱出ゾーンの最短距離(px)。近すぎると漁らずに終わる */
  spawnToExtract: 1400,
  /** 開始直後に見つからないための、開始位置から敵までの距離(px)。敵の視界より広く取る */
  squadToSpawn: 750,
  sniperToSpawn: 850,
  /** 脱出ゾーンの真上に敵を置かない */
  enemyToExtract: 350,
  /** 小隊どうし・狙撃役どうしの間隔(px) */
  squadGap: 380,
  sniperGap: 640,
  /** 1体だけの敵が、ほかの敵から離れる間隔(px)。center の敵は、マップの中心からこの半径(px)の中に置く */
  aloneGap: 300,
  centerRadius: 720,
  /** 箱の数と、箱どうしの間隔(px) */
  crates: 10,
  milcrates: 2,
  crateGap: 250,
  milcrateGap: 400,
} as const;

// ---------------------------------------------------------------------------
// 撃ち味の演出(§5)
// ---------------------------------------------------------------------------
export const FEEL = {
  /** 撃った後、ミニマップの銃声の輪が元の薄さに戻るまで */
  mapNoiseMs: 500,
  /** キル時に時間を止める長さ */
  hitStopKillMs: 40,

  /** 倒した場所で弾ける光と、広がる輪(大きさは直径px)。画面は酔うので揺らさない */
  killFlashSize: 110,
  killFlashMs: 130,
  killRingSize: 150,
  killRingMs: 300,

  /** 自機の銃の跳ねが戻る速さ(1秒で e^-x) */
  gunKickDecay: 22,
  /** 銃口が壁に入る時に、肩を軸に銃をそらす角度の上限(度)と、そらす動きの速さ(1秒で e^-x) */
  gunTurnMax: 100,
  /** 反対側へそらす方がこの角度(度)より楽な時だけ、反対側へそらす */
  gunTurnBias: 30,
  /** 銃の届く範囲に壁があるかを調べる距離(px)と、壁との間に残す隙間(px) */
  gunCheck: 90,
  gunGap: 3,
  gunTurnSpeed: 18,
  /** 狙撃の予告線と銃のずれがこの角度(ラジアン)より小さければ、すぐに合わせる */
  laserSnap: 0.1,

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

  /** 頭の上に出す表示(体力・発見の印)の高さ(px) */
  overhead: 36,
  /** ラッシャーの棍棒: 振りかぶる角度と振り下ろす角度(度)、元に戻る速さ(1秒で e^-x) */
  clubRaise: 55,
  clubStrike: 95,
  clubDecay: 7,

  /** 近接の予告で膨らむ量(1 で2倍)と、振った跡の表示時間 */
  windupSwell: 0.35,
  slashMs: 160,
  /** 銃声が届く範囲を示す輪が広がる時間 */
  pingMs: 520,

  /** 残り時間の警告で画面の縁が点滅する濃さと、1往復の時間 */
  warningAlpha: 0.5,
  warningPulseMs: 900,

  /** 弾痕 */
  bulletHoleMs: 4000,
  bulletHoleMax: 48,

  /** 粒子の数 */
  wallSparks: 5,
  bloodSparks: 5,
  killSparks: 26,

  /** 被弾時の赤い縁 */
  hurtFlashAlpha: 0.45,
  hurtFlashMs: 320,
} as const;

// ---------------------------------------------------------------------------
// 効果音の音量
// ---------------------------------------------------------------------------
export const SOUND = {
  shotAr: 0.95,
  shotSmg: 0.95,
  shotSg: 1.1,
  shotDmr: 1.15,
  shotEnemy: 0.5,
  shotSniper: 0.8,
  laser: 0.4,
  gruntDie: 0.36,
  rusherDie: 0.42,
  marksmanDie: 0.42,
  melee: 0.6,
  shell: 0.5,
  hit: 0.55,
  /** ヘッドショットの命中音: 音量の倍率と、音の高さ(100 で半音) */
  headGain: 1.5,
  headDetune: 350,
  kill: 1.1,
  wall: 0.3,
  hurt: 0.52,
  reloadStart: 0.6,
  reloadEnd: 0.5,
  empty: 0.35,
  dryFire: 0.6,
  charge: 0.3,
  crateOpen: 0.6,
  pickup: 0.3,
  warning: 0.5,
  alarm: 0.55,
  extractTick: 0.42,
  extracted: 0.8,
  timeUp: 0.6,
  count: 0.25,
  upgrade: 0.55,
  unlock: 0.65,
  tap: 0.8,
  deploy: 0.6,
  /** この距離(px)で敵の銃声が聞こえなくなる */
  hearRange: 900,
  /** 倒れる声を、キル音の打撃より少し遅らせる秒数 */
  dieVoiceDelay: 0.07,
  /** 横にこの距離(px)離れると、左右の振り分けが最大になる。最大でも片側だけにはしない(0〜1) */
  panRange: 500,
  panMax: 0.6,
  /** 同じ音を重ねない間隔。散弾が一斉に当たった時の音割れを防ぐ */
  minGapMs: 18,
  /** 音源ファイルの読み込みを諦めて、合成音で始めるまでの時間 */
  loadTimeoutMs: 10000,
  /** 全体の音量がこれを超えた分だけ、割れないように丸める(1 が上限) */
  softClipFrom: 0.6,
  /** 連射が単調にならないよう音程をばらつかせる幅(セント) */
  detune: 90,
} as const;
