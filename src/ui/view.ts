import Phaser from 'phaser';
import { RENDER } from '../config/balance';

/**
 * 画面の細かさ。座標はすべて「見た目の px」のまま、キャンバスだけを端末の実際の画素数で持ち、
 * カメラの拡大で合わせる。画面に映る範囲や操作の距離は、細かさを変えても変わらない。
 */
let res = Math.min(RENDER.maxResolution, Math.max(1, window.devicePixelRatio || 1));

/** 起動時に作る画像の細かさ(1px あたりの画素数)。タイルがずれないよう整数にする */
export const TEX_SCALE = Math.ceil(res);

/** 見た目の 1px あたりの画素数 */
export function resolution(): number {
  return res;
}

/** 見た目の px での画面の大きさ */
export function viewSize(scene: Phaser.Scene): { width: number; height: number } {
  return { width: scene.scale.width / res, height: scene.scale.height / res };
}

/** 画面に固定された表示のカメラ。左上を基準に拡大する */
export function useScreenCamera(scene: Phaser.Scene, cam = scene.cameras.main): void {
  cam.setOrigin(0, 0);
  useZoom(scene, cam);
}

/** カメラの拡大を、画面の細かさに合わせ続ける */
export function useZoom(scene: Phaser.Scene, cam: Phaser.Cameras.Scene2D.Camera): void {
  const fit = () => cam.setZoom(res);
  fit();
  scene.scale.on(Phaser.Scale.Events.RESIZE, fit);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.scale.off(Phaser.Scale.Events.RESIZE, fit));
}

/** 置いてある要素の大きさに、キャンバスを合わせる */
export function fitCanvas(game: Phaser.Game, parent: HTMLElement): void {
  const w = Math.round(parent.clientWidth * res);
  const h = Math.round(parent.clientHeight * res);
  if (w > 0 && h > 0 && (game.scale.width !== w || game.scale.height !== h)) game.scale.resize(w, h);
}

/** 遊んでいる途中で細かさを変える */
export function setResolution(game: Phaser.Game, next: number): void {
  const parent = document.getElementById('game');
  if (!parent || next === res) return;
  // 押したままの指の位置も換算する。しないと、次に指が動くまでスティックがずれる
  for (const p of game.input.pointers) p.position.scale(next / res);
  res = next;
  fitCanvas(game, parent);
}
