import { DEFAULT_WEAPON, LEVELS, type WeaponId } from '../config/balance';
import { clearLevel, type LevelProgress } from '../logic/Levels';
import type { LootBag } from '../logic/RaidState';
import { MAX_LEVEL, WEAPON_IDS, advance, type Stash, type WeaponLevels } from '../logic/Upgrades';

const KEY = 'scrap-raid-save';
/** 保存形式を変えたら上げる。1: 物資とラン回数 / 2: 武器のレベルと装備を追加 / 3: 到達レベルを追加 */
const VERSION = 3;

/** 倉庫の物資と武器、そのほかの記録 */
export interface SaveData extends Stash, LevelProgress {
  version: number;
  /** 最後に選んだ武器 */
  equipped: WeaponId;
  /** 通算のラン回数。チュートリアルは数えない */
  runs: number;
  /** チュートリアルを終えた(または飛ばした) */
  tutorialDone: boolean;
}

/** 端末に保存できない時に、アプリを開いている間だけ進み具合を保つための控え */
let unsaved: string | null = null;

/**
 * 保存がない・壊れている項目は、項目ごとに初期値へ戻す。
 * 古い形式にない項目も初期値で補われるので、物資やラン回数は引き継がれる。
 */
export function loadSave(): SaveData {
  let raw: unknown = null;
  try {
    raw = JSON.parse(unsaved ?? localStorage.getItem(KEY) ?? 'null');
  } catch {
    // 下の初期値で続行する
  }
  const d = record(raw);
  const levels = record(d.weapons);
  const weapons = {} as WeaponLevels;
  for (const id of WEAPON_IDS) weapons[id] = Math.min(MAX_LEVEL, count(levels[id]));
  weapons[DEFAULT_WEAPON] = Math.max(1, weapons[DEFAULT_WEAPON]);
  const equipped = WEAPON_IDS.find((id) => id === d.equipped && weapons[id] > 0) ?? DEFAULT_WEAPON;
  const runs = count(d.runs);
  // チュートリアルができる前から遊んでいる人には出さない
  const tutorialDone = d.tutorialDone === true || runs > 0;
  // レベル制の前のセーブには、それまでの難しさに近いレベルを割り当てる
  const level = Math.min(LEVELS.max, count(d.level) || (LEVELS.fromOldRuns.find((o) => runs >= o.runs)?.level ?? 1));
  const stage = Math.min(level, count(d.stage) || level);
  return { version: VERSION, scrap: count(d.scrap), blueprint: count(d.blueprint), weapons, equipped, runs, tutorialDone, level, stage };
}

/**
 * stage のレベルに出撃した結果を、倉庫とレベルに反映して保存する。
 * 脱出に失敗した時は secured に null を渡す(拾った物資だけを失い、倉庫もレベルも減らない)。
 */
export function commitRun(secured: LootBag | null, stage: number): { save: SaveData; levelUp: boolean } {
  const save = loadSave();
  save.runs++;
  const levelUp = secured !== null && clearLevel(save, stage);
  return { save: store(deposit(save, secured)), levelUp };
}

/** 次に出撃するレベルを選ぶ。到達したレベルより上は選べない */
export function selectStage(stage: number): SaveData {
  const save = loadSave();
  save.stage = Math.max(1, Math.min(save.level, stage));
  return store(save);
}

/** チュートリアルの結果を反映する。倒れた時は done に false を渡し、次もチュートリアルから始める */
export function commitTutorial(secured: LootBag | null, done: boolean): SaveData {
  const save = loadSave();
  save.tutorialDone ||= done;
  return store(deposit(save, secured));
}

function deposit(save: SaveData, loot: LootBag | null): SaveData {
  save.scrap += loot?.scrap ?? 0;
  save.blueprint += loot?.blueprint ?? 0;
  return save;
}

/** 武器を解放・強化して保存する。できなければ null。解放した武器はそのまま装備する */
export function advanceWeapon(id: WeaponId): SaveData | null {
  const save = loadSave();
  if (!advance(save, id)) return null;
  if (save.weapons[id] === 1) save.equipped = id;
  return store(save);
}

/** 解放済みの武器を装備する */
export function equipWeapon(id: WeaponId): SaveData {
  const save = loadSave();
  if (save.weapons[id] > 0) save.equipped = id;
  return store(save);
}

function store(save: SaveData): SaveData {
  const json = JSON.stringify(save);
  try {
    localStorage.setItem(KEY, json);
    unsaved = null;
  } catch {
    unsaved = json;
  }
  return save;
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

function record(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}
