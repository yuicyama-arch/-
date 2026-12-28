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
  tapFireTimeoutMs: 700,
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
  magazine: number;
  /** 出撃時の予備弾 */
  reserve: number;
  reloadMs: number;
  /** 1発ずつ込める(ショットガン)。reloadMs は空から満タンまでの時間で、中断してもそれまでに込めた分は残る */
  reloadPerShell: boolean;
  range: number;
  /** 弾速(px/s)。ほぼ即着弾だが弾道は見える速さ */
  bulletSpeed: number;
  /** 拡散角(度): 初期→最大。弾が散る扇の全幅(照準線を中心に ±半分) */
  spreadMin: number;
  spreadMax: number;
  /** 1発ごとの拡散増加(度) */
  spreadPerShot: number;
  /** 射撃をやめた時の収束速度(度/s) */
  spreadRecovery: number;
  /** 装備中の移動速度倍率 */
  moveSpeedMul: number;
  /** 銃声を聞きつけて敵が集まってくる範囲(px)。0 なら聞かれない */
  noiseRange: number;
  /** 弾が敵を貫通する(壁では止まる) */
  pierces: boolean;
  /** タップ1回(オートエイム)で撃つ発数 */
  tapShots: number;
  /** オートエイムが敵の移動先を見越して狙う。false なら撃った瞬間の位置を狙う */
  tapLeads: boolean;
  /**
   * 移動中に最大威力を出すのに要る、ための時間(0 ならためない)。止まっていればためずに最大威力で撃てる。
   * 狙って撃つ時は1発ごとに自動でため、オートエイムでは指を置いている間ためて、離すと撃つ
   */
  chargeMs: number;
  /** 移動中に、ため切らずに撃った時の威力(倍率) */
  quickPower: number;
  /** オートエイムのぶれ(度、±)。角度なので、遠い敵ほど外れやすくなる */
  tapError: number;
  /** 銃口までの距離(px、自機の中心から)。見た目の銃の長さと弾道の描き始め */
  barrel: number;
  /** 発砲時の銃の跳ね(px)と画面揺れ */
  kick: number;
  shake: { readonly px: number; readonly ms: number };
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
    magazine: 30,
    reserve: 120,
    reloadMs: 1800,
    reloadPerShell: false,
    range: 550,
    bulletSpeed: 1700,
    spreadMin: 2,
    spreadMax: 8,
    spreadPerShot: 0.9,
    spreadRecovery: 18,
    moveSpeedMul: 1.0,
    noiseRange: 0,
    pierces: false,
    tapShots: 4,
    tapLeads: true,
    tapError: 4,
    chargeMs: 0,
    quickPower: 1,
    barrel: 24,
    kick: 4,
    shake: { px: 1.4, ms: 60 },
    flash: 1,
  },
  smg_hornet: {
    id: 'smg_hornet',
    name: 'SMG ホーネット',
    damage: 7,
    damagePerLevel: 0.08,
    pellets: 1,
    fireRate: 13,
    magazine: 35,
    reserve: 175,
    reloadMs: 1500,
    reloadPerShell: false,
    range: 380,
    bulletSpeed: 1700,
    spreadMin: 4,
    spreadMax: 12,
    spreadPerShot: 0.8,
    spreadRecovery: 24,
    moveSpeedMul: 1.1,
    noiseRange: 0,
    pierces: false,
    tapShots: 6,
    tapLeads: true,
    tapError: 5,
    chargeMs: 0,
    quickPower: 1,
    barrel: 20,
    kick: 3,
    shake: { px: 1.1, ms: 50 },
    flash: 0.85,
  },
  sg_bulldog: {
    id: 'sg_bulldog',
    name: 'SG ブルドッグ',
    damage: 5,
    damagePerLevel: 0.08,
    pellets: 8,
    fireRate: 1.2,
    magazine: 6,
    reserve: 30,
    reloadMs: 2500,
    reloadPerShell: true,
    range: 260,
    bulletSpeed: 1700,
    spreadMin: 12,
    spreadMax: 12,
    spreadPerShot: 0,
    spreadRecovery: 0,
    moveSpeedMul: 1.0,
    noiseRange: 0,
    pierces: false,
    tapShots: 1,
    tapLeads: true,
    tapError: 3,
    chargeMs: 0,
    quickPower: 1,
    barrel: 25,
    kick: 9,
    shake: { px: 5, ms: 120 },
    flash: 1.7,
  },
  dmr_heron: {
    id: 'dmr_heron',
    name: 'DMR ヘロン',
    damage: 45,
    // 最大レベルで初めて、ラッシャー(HP 60)を1発で倒せる
    damagePerLevel: 0.04,
    pellets: 1,
    fireRate: 1.5,
    magazine: 10,
    reserve: 40,
    reloadMs: 2000,
    reloadPerShell: false,
    range: 800,
    bulletSpeed: 3000,
    spreadMin: 0.5,
    spreadMax: 0.5,
    spreadPerShot: 0,
    spreadRecovery: 0,
    moveSpeedMul: 1.0,
    noiseRange: 700,
    pierces: true,
    tapShots: 1,
    tapLeads: false,
    tapError: 6,
    chargeMs: 200,
    quickPower: 0.75,
    barrel: 32,
    kick: 8,
    shake: { px: 4, ms: 110 },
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
  /** 1Lvごとに減る拡散(元の値に対する割合)。増える威力は武器ごとの damagePerLevel */
  spreadPerLevel: 0.03,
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
  /** 敵の銃口までの距離(px、敵の中心から) */
  enemyBarrel: 22,
} as const;

// ---------------------------------------------------------------------------
// 敵
// ---------------------------------------------------------------------------
export type EnemyKind = 'grunt' | 'rusher' | 'marksman';

export interface EnemyDef {
  hp: number;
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
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  grunt: {
    hp: 40,
    radius: 14,
    patrolSpeed: 60,
    combatSpeed: 125,
    searchSpeed: 110,
    turnRate: 420,
    sightRange: 430,
    sightAngle: 130,
    loseRange: 560,
    reactionMs: 420,
    patrolRadius: 170,
    hitPush: 130,
  },
  rusher: {
    hp: 60,
    radius: 16,
    patrolSpeed: 75,
    combatSpeed: 250,
    searchSpeed: 170,
    turnRate: 720,
    sightRange: 430,
    sightAngle: 130,
    loseRange: 600,
    reactionMs: 500,
    patrolRadius: 170,
    hitPush: 90,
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
  },
};

/** 敵の種類によらない行動 */
export const ENEMY_AI = {
  /** この距離なら背後でも気づく */
  senseRange: 90,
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
  /** 横移動の向きを変える間隔と、前後移動に対する強さ */
  strafeMinMs: 700,
  strafeMaxMs: 1500,
  strafeWeight: 0.6,
} as const;

/** ラッシャー: 突進して殴る */
export const RUSHER = {
  damage: 25,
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
} as const;

/** マークスマン: 予告線を出してから狙撃する */
export const MARKSMAN = {
  damage: 30,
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
} as const;

// ---------------------------------------------------------------------------
// 1ランごとの配置(候補地は src/data/map01.json)
// ---------------------------------------------------------------------------
export type SpotArea = 'center' | 'outer' | 'sniper';

export interface Squad {
  area: SpotArea;
  members: readonly EnemyKind[];
}

/** 難易度の1段階 */
export interface Difficulty {
  /** 通算のラン回数がこれ以上になると、この段階になる */
  fromRuns: number;
  /** 敵の編成。中央ほど人数が多く、突進役も混ざる */
  squads: readonly Squad[];
  /** 脱出を始めた時に1回だけ湧く増援 */
  wave: readonly EnemyKind[];
}

/** 難易度曲線。易しい順に並べる */
export const DIFFICULTY: readonly Difficulty[] = [
  {
    fromRuns: 0,
    squads: [
      { area: 'center', members: ['grunt', 'grunt', 'grunt'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt'] },
      { area: 'sniper', members: ['marksman'] },
    ],
    wave: ['grunt', 'rusher', 'grunt'],
  },
  {
    fromRuns: 3,
    squads: [
      { area: 'center', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
    ],
    wave: ['grunt', 'rusher', 'grunt', 'grunt'],
  },
  {
    fromRuns: 8,
    squads: [
      { area: 'center', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
    ],
    wave: ['grunt', 'rusher', 'grunt', 'rusher', 'grunt'],
  },
  {
    fromRuns: 16,
    squads: [
      { area: 'center', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'grunt'] },
      { area: 'outer', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
    ],
    wave: ['grunt', 'rusher', 'grunt', 'rusher', 'grunt', 'grunt'],
  },
  {
    fromRuns: 28,
    squads: [
      { area: 'center', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'rusher', 'rusher'] },
      { area: 'center', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'outer', members: ['grunt', 'grunt', 'rusher'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
      { area: 'sniper', members: ['marksman'] },
    ],
    wave: ['grunt', 'rusher', 'grunt', 'rusher', 'grunt', 'rusher', 'grunt'],
  },
];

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
  /** キル時に時間を止める長さ */
  hitStopKillMs: 40,

  /** 画面揺れ: 強さ(px)と長さ */
  shakeKill: { px: 5, ms: 130 },
  shakeHurt: { px: 9, ms: 190 },
  shakeDeath: { px: 14, ms: 420 },

  /** 自機の銃の跳ねが戻る速さ(1秒で e^-x) */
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
  shotSmg: 0.42,
  shotSg: 0.9,
  shotDmr: 0.9,
  shotEnemy: 0.42,
  shotSniper: 0.8,
  laser: 0.4,
  rusherCry: 0.6,
  melee: 0.6,
  shell: 0.4,
  hit: 0.5,
  kill: 0.75,
  wall: 0.16,
  hurt: 0.6,
  reloadStart: 0.4,
  reloadEnd: 0.5,
  empty: 0.35,
  charge: 0.3,
  crateOpen: 0.55,
  pickup: 0.3,
  warning: 0.5,
  alarm: 0.55,
  extractTick: 0.5,
  extracted: 0.7,
  timeUp: 0.6,
  heartbeat: 0.8,
  count: 0.25,
  upgrade: 0.55,
  unlock: 0.65,
  tap: 0.8,
  deploy: 0.6,
  /** この距離(px)で敵の銃声が聞こえなくなる */
  hearRange: 900,
  /** 横にこの距離(px)離れると、左右の振り分けが最大になる。最大でも片側だけにはしない(0〜1) */
  panRange: 500,
  panMax: 0.6,
  /** 同じ音を重ねない間隔。散弾が一斉に当たった時の音割れを防ぐ */
  minGapMs: 18,
  /** 音源ファイルの読み込みを諦めて、合成音で始めるまでの時間 */
  loadTimeoutMs: 6000,
  /** 全体の音量がこれを超えた分だけ、割れないように丸める(1 が上限) */
  softClipFrom: 0.6,
  /** 連射が単調にならないよう音程をばらつかせる幅(セント) */
  detune: 90,
} as const;
