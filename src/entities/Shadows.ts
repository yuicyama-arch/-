import Phaser from 'phaser';
import { RIG } from '../config/balance';

/**
 * キャラの影。1つずつ床に重ねると、上半身と脚の影や、隣り合う敵の影が重なった所だけ濃くなる。
 * すべての影を1枚の画像に描いてから、まとめて薄く重ねる。
 */
export class Shadows {
  private readonly sheet: Phaser.GameObjects.RenderTexture;
  private readonly casters = new Set<Phaser.GameObjects.Image>();

  constructor(
    private readonly scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
  ) {
    this.sheet = scene.add.renderTexture(0, 0, 1, 1).setOrigin(0).setScale(1 / RIG.shadowDetail);
    this.sheet.setDepth(RIG.shadowDepth).setAlpha(RIG.shadowAlpha);
    this.sheet.camera.setOrigin(0).setZoom(RIG.shadowDetail);
    layer.add(this.sheet);
  }

  /** 影を1つ増やす。位置と絵は、呼び出した側が決める */
  add(texture: string): Phaser.GameObjects.Image {
    const shadow = this.scene.make.image({ key: texture, add: false });
    this.casters.add(shadow);
    shadow.once(Phaser.GameObjects.Events.DESTROY, () => this.casters.delete(shadow));
    return shadow;
  }

  /** 今の画面に映る影を描き直す。キャラを動かした後に呼ぶ */
  draw(): void {
    const { sheet } = this;
    const view = this.scene.cameras.main.worldView;
    // カメラはこの後で動くので、まわりを少し広めに描いておく
    const margin = RIG.shadowMargin;
    const width = Math.ceil(view.width + margin * 2);
    const height = Math.ceil(view.height + margin * 2);
    const [w, h] = [width * RIG.shadowDetail, height * RIG.shadowDetail];
    if (sheet.width !== w || sheet.height !== h) sheet.resize(w, h);
    const x = Math.floor(view.x - margin);
    const y = Math.floor(view.y - margin);
    sheet.setPosition(x, y);
    sheet.camera.setScroll(x, y);
    sheet.clear().beginDraw();
    for (const shadow of this.casters) {
      const reach = Math.max(shadow.displayWidth, shadow.displayHeight);
      const seen = shadow.x + reach > x && shadow.x - reach < x + width && shadow.y + reach > y && shadow.y - reach < y + height;
      if (shadow.visible && shadow.alpha > 0 && seen) sheet.batchDraw(shadow);
    }
    sheet.endDraw();
  }
}
