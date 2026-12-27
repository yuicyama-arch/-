const KEY = 'scrap-raid-settings';

export interface Settings {
  /** 移動スティックを決まった位置に固定する。false なら指を置いた場所に出る */
  fixedMoveStick: boolean;
}

export function loadSettings(): Settings {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    // 下の初期値で続行する
  }
  const d = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  return { fixedMoveStick: d.fixedMoveStick === true };
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // 保存できない環境では、次に読む時に初期値へ戻る
  }
}
