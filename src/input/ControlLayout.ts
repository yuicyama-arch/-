import { CONTROLS } from '../config/balance';

export type ControlId = 'move' | 'aim' | 'reload';

interface Offset {
  /** 画面の端からの距離(px)。移動スティックは左端、それ以外は右端から */
  side: number;
  /** 画面の下端からの距離(px) */
  bottom: number;
}

/** 操作ボタンの配置。画面の大きさが変わっても親指との距離が保たれるよう、端からの距離で持つ */
export type ControlLayout = Record<ControlId, Offset>;

export function defaultLayout(): ControlLayout {
  return {
    move: { side: CONTROLS.stickGuideSideMargin, bottom: CONTROLS.stickGuideBottomMargin },
    aim: { side: CONTROLS.stickGuideSideMargin, bottom: CONTROLS.stickGuideBottomMargin },
    reload: { side: CONTROLS.reloadButtonRight, bottom: CONTROLS.reloadButtonBottom },
  };
}

/** 見た目の半径(px)。スティックはノブがはみ出す分だけ可動範囲より大きい */
export function controlRadius(id: ControlId): number {
  return id === 'reload' ? CONTROLS.reloadButtonRadius : CONTROLS.stickRadius + CONTROLS.knobRadius * 0.5;
}

/** 画面上の中心位置。画面の外や、担当する半分の外には出さない */
export function controlPosition(layout: ControlLayout, id: ControlId, w: number, h: number): { x: number; y: number } {
  const { side, bottom } = layout[id];
  const r = controlRadius(id);
  const half = w * CONTROLS.leftZoneRatio;
  const min = { x: id === 'aim' ? half + r : r, y: CONTROLS.layoutTopMargin + r };
  const max = { x: id === 'move' ? half - r : w - r, y: h - r };
  return {
    x: clamp(id === 'move' ? side : w - side, min.x, max.x),
    y: clamp(h - bottom, min.y, max.y),
  };
}

/** 画面上の位置を、配置として記録する */
export function placeControl(layout: ControlLayout, id: ControlId, x: number, y: number, w: number, h: number): void {
  layout[id] = { side: id === 'move' ? x : w - x, bottom: h - y };
  const p = controlPosition(layout, id, w, h);
  layout[id] = { side: id === 'move' ? p.x : w - p.x, bottom: h - p.y };
}

/** ボタンどうしが重なっているか */
export function overlaps(layout: ControlLayout, w: number, h: number): boolean {
  const reload = controlPosition(layout, 'reload', w, h);
  return (['move', 'aim'] as const).some((id) => {
    const p = controlPosition(layout, id, w, h);
    return Math.hypot(p.x - reload.x, p.y - reload.y) < controlRadius(id) + controlRadius('reload');
  });
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
