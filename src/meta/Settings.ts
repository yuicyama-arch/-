import { clampSize, defaultLayout, type ControlId, type ControlLayout } from '../input/ControlLayout';

const KEY = 'scrap-raid-settings';

export interface Settings {
  /** スティックを決まった位置に固定する。false なら指を置いた場所に出る */
  fixedMoveStick: boolean;
  fixedAimStick: boolean;
  layout: ControlLayout;
  sound: boolean;
}

/** 保存がない・壊れている項目は、項目ごとに初期値へ戻す */
export function loadSettings(): Settings {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    // 下の初期値で続行する
  }
  const d = record(raw);
  const saved = record(d.layout);
  const layout = defaultLayout();
  for (const id of Object.keys(layout) as ControlId[]) {
    const { side, bottom, size } = record(saved[id]);
    if (Number.isFinite(side) && Number.isFinite(bottom)) Object.assign(layout[id], { side, bottom });
    if (Number.isFinite(size)) layout[id].size = clampSize(size as number);
  }
  return { fixedMoveStick: d.fixedMoveStick === true, fixedAimStick: d.fixedAimStick === true, layout, sound: d.sound !== false };
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // 保存できない環境では、次に読む時に初期値へ戻る
  }
}

function record(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}
