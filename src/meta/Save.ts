import type { LootBag } from '../logic/RaidState';

const KEY = 'scrap-raid-save';
/** 保存形式を変えたら上げ、load で古い形式から変換する */
const VERSION = 1;

export interface SaveData {
  version: number;
  /** 倉庫の物資 */
  scrap: number;
  blueprint: number;
  /** 通算のラン回数 */
  runs: number;
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

/** 保存がない・壊れている・読めない(プライベートブラウズ等)時は初期状態を返す */
export function loadSave(): SaveData {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    // 下の初期値で続行する
  }
  const d = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof SaveData, unknown>>;
  return { version: VERSION, scrap: count(d.scrap), blueprint: count(d.blueprint), runs: count(d.runs) };
}

/**
 * ランの結果を倉庫に反映して保存する。
 * 脱出に失敗した時は secured に null を渡す(拾った物資だけを失い、倉庫は減らない)。
 */
export function commitRun(secured: LootBag | null): SaveData {
  const save = loadSave();
  save.runs++;
  if (secured) {
    save.scrap += secured.scrap;
    save.blueprint += secured.blueprint;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // 保存できない環境でも遊べるようにする
  }
  return save;
}
