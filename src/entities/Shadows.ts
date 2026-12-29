import Phaser from 'phaser';
import { RIG } from '../config/balance';

/** 型定義には無いが、絵が自分を描くための関数 */
interface Drawable {
  renderWebGL(renderer: Phaser.Renderer.WebGL.WebGLRenderer, src: Phaser.GameObjects.Image, camera: Phaser.Cameras.Scene2D.BaseCamera): void;
}

/**
 * キャラの影。1つずつ床に重ねると、上半身と脚の影や、隣り合う敵の影が重なった所だけ濃くなる。
 * すべての影を1枚の画像に描いてから、まとめて薄く重ねる。
 */
export class Shadows {
  private sheet?: Phaser.GameObjects.RenderTexture;
  private readonly casters = new Set<Phaser.GameObjects.Image>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Layer,
  ) {}

  /** 影を1つ増やす。位置と絵は、呼び出した側が決める */
  add(texture: string): Phaser.GameObjects.Image {
    const shadow = this.scene.make.image({ key: texture, add: false });
    this.casters.add(shadow);
    shadow.once(Phaser.GameObjects.Events.DESTROY, () => this.casters.delete(shadow));
    return shadow;
  }

  /** 今の画面に映る影を描き直す。キャラを動かした後に呼ぶ */
  draw(): void {
    // カメラはこの後で動くので、まわりを少し広めに描いておく
    const { x, y, right, bottom, width, height } = this.scene.cameras.main.worldView;
    const margin = RIG.shadowMargin;
    const area = { left: x - margin, top: y - margin, right: right + margin, bottom: bottom + margin };
    // 広い範囲に重ねるほど重いので、影のある所だけを囲む
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const seen: Phaser.GameObjects.Image[] = [];
    for (const shadow of this.casters) {
      const left = shadow.x - shadow.displayOriginX * shadow.scaleX;
      const top = shadow.y - shadow.displayOriginY * shadow.scaleY;
      const end = { x: left + shadow.displayWidth, y: top + shadow.displayHeight };
      if (!shadow.visible || shadow.alpha === 0 || left > area.right || top > area.bottom || end.x < area.left || end.y < area.top) continue;
      seen.push(shadow);
      box.left = Math.min(box.left, left);
      box.top = Math.min(box.top, top);
      box.right = Math.max(box.right, end.x);
      box.bottom = Math.max(box.bottom, end.y);
    }
    const sheet = this.fit(Math.ceil(width + margin * 2) * RIG.shadowDetail, Math.ceil(height + margin * 2) * RIG.shadowDetail);
    sheet.setVisible(seen.length > 0);
    if (seen.length === 0) return;
    const ox = Math.floor(Math.max(box.left, area.left)) - 1;
    const oy = Math.floor(Math.max(box.top, area.top)) - 1;
    sheet.setPosition(ox, oy);
    sheet.setCrop(0, 0, (Math.min(box.right, area.right) - ox + 1) * RIG.shadowDetail, (Math.min(box.bottom, area.bottom) - oy + 1) * RIG.shadowDetail);
    this.paint(sheet, seen);
  }

  /** RenderTexture の draw は、別の画像に描いてから写すので重い。写しを省いて直接描く */
  private paint(sheet: Phaser.GameObjects.RenderTexture, shadows: readonly Phaser.GameObjects.Image[]): void {
    const { renderer } = this.scene.game;
    const { renderTarget } = sheet.texture as Phaser.Textures.DynamicTexture;
    if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) || !renderTarget) {
      sheet.camera.setScroll(sheet.x, sheet.y);
      sheet.clear().draw([...shadows]);
      return;
    }
    const camera = sheet.camera as Phaser.Cameras.Scene2D.Camera & { preRender(): void };
    // 直接描いた画像は上下が逆さになるので、逆さに描いておく
    camera.setZoom(RIG.shadowDetail, -RIG.shadowDetail).setScroll(sheet.x, sheet.y + sheet.height / RIG.shadowDetail);
    camera.preRender();
    renderTarget.clear();
    renderTarget.bind(true);
    renderer.setProjectionMatrix(sheet.width, sheet.height);
    renderer.setBlendMode(Phaser.BlendModes.NORMAL);
    for (const shadow of shadows) (shadow as unknown as Drawable).renderWebGL(renderer, shadow, camera);
    renderTarget.unbind(true);
    renderer.resetProjectionMatrix();
    renderer.resetScissor();
    renderer.resetViewport();
  }

  /** 影を描く画像。画面の大きさが変わったら作り直す(RenderTexture.resize では、作り直した後に何も描けなくなる) */
  private fit(width: number, height: number): Phaser.GameObjects.RenderTexture {
    if (this.sheet?.width === width && this.sheet.height === height) return this.sheet;
    this.sheet?.destroy();
    const sheet = this.scene.add.renderTexture(0, 0, width, height).setOrigin(0).setScale(1 / RIG.shadowDetail);
    sheet.setDepth(RIG.shadowDepth).setAlpha(RIG.shadowAlpha);
    sheet.camera.setOrigin(0).setZoom(RIG.shadowDetail);
    this.layer.add(sheet);
    this.sheet = sheet;
    return sheet;
  }
}
