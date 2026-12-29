import { WALL_LOOK } from '../config/balance';
import type { MapData } from './MapData';
import { GATE_ART } from './Textures';

/** マスの上端から、足元を隠す上面が始まるまでの長さ。隠すものが無ければ null */
function lidTop(map: MapData, tx: number, ty: number): number | null {
  // マップの外は、壁の扱いでも何も描かれていない
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height || !map.isWall(tx, ty)) return null;
  if (!map.gate.some((g) => g.tx === tx && g.ty === ty)) return 0;
  // 閉じた扉は壁より少し低い。左右の壁の扉は薄く、足まで届かない
  return map.gate.every((g) => g.ty === ty) ? GATE_ART.top : null;
}

/**
 * 縦に細長い絵(x の列の top から bottom まで)のうち、壁に隠れずに見える範囲 [上, 下]。
 * 壁には高さがあり、斜め上から見るので、向こう側に立つ人の足元は壁の上面に隠れる。
 * foot は、その人が立っている所(足元の中央の y)。壁の手前の面のふちより手前にいれば、隠れない
 */
export function groundedSpan(map: MapData, x: number, top: number, bottom: number, foot: number): [number, number] {
  const ts = map.tileSize;
  const tx = Math.floor(x / ts);
  let from = -1;
  let to = -1;
  for (let ty = Math.floor(top / ts); ty * ts < bottom; ty++) {
    const base = (ty + 1) * ts + WALL_LOOK.skirt;
    const lid = foot < base ? lidTop(map, tx, ty) : null;
    if (lid !== null) {
      if (from < 0) from = ty * ts + lid;
      to = base;
    } else if (from >= 0) {
      break;
    }
  }
  if (from < 0) return [top, bottom];
  // 上から隠れているなら、壁の下に出ている分だけが見える
  return from <= top ? [Math.min(to, bottom), bottom] : [top, from];
}
