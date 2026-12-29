import Phaser from 'phaser';
import { EXTRACT } from '../config/balance';
import type { MapData } from './MapData';
import { GATE_ART, TEX } from './Textures';

/** 床の影より上、壁より下。開いた時に、左右(上下)の壁の下へ滑り込ませる */
const DEPTH = 0.35;
const GLOW = { alarm: 0xff2a1a, open: 0x4dffa0, scale: 2.2, alarmAlpha: 0.75, openAlpha: 0.5 } as const;

/** 脱出の扉の表示。2枚の扉が、真ん中から分かれて開く */
export class Gate {
  /** 扉のある所の真ん中 */
  readonly center: { x: number; y: number };
  private readonly halves: Phaser.GameObjects.Image[];
  private readonly glow: Phaser.GameObjects.Image;
  private readonly horizontal: boolean;
  private readonly tileSize: number;
  private opened = false;

  constructor(
    private readonly scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
    map: MapData,
  ) {
    const [a, b] = map.gate;
    const half = map.tileSize / 2;
    const [from, to] = [map.tileCenter(a), map.tileCenter(b)];
    this.tileSize = map.tileSize;
    this.center = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    this.horizontal = a.ty === b.ty;
    // 下の端の壁は、手前の面のうちマップの外にはみ出す分を描いていないので、扉も合わせる
    const wide = a.ty === map.height - 1 ? TEX.gateLow : TEX.gateWide;
    this.halves = [from, to].map((p, i) => {
      const img = this.horizontal
        ? scene.add.image(p.x, p.y - half + GATE_ART.top, wide).setOrigin(0.5, 0).setFlipX(i === 1)
        : scene.add.image(p.x, p.y, TEX.gateTall).setFlipY(i === 1);
      return img.setDepth(DEPTH);
    });
    this.glow = scene.add.image(this.center.x, this.center.y, TEX.killFlash).setDepth(1).setScale(GLOW.scale).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    layer.add([...this.halves, this.glow]);
  }

  open(): void {
    this.opened = true;
    this.halves.forEach((img, i) => {
      const to = (i === 0 ? -1 : 1) * this.tileSize;
      this.scene.tweens.add({ targets: img, ...(this.horizontal ? { x: img.x + to } : { y: img.y + to }), duration: EXTRACT.gateSlideMs, ease: 'Quad.easeIn' });
    });
  }

  /** 警報の間は赤く点滅し、開いたら緑に光る */
  update(time: number, alarming: boolean): void {
    if (this.opened) this.glow.setTint(GLOW.open).setAlpha(GLOW.openAlpha * (0.8 + 0.2 * Math.sin(time / 200)));
    else if (alarming) this.glow.setTint(GLOW.alarm).setAlpha(GLOW.alarmAlpha * (0.5 + 0.5 * Math.sin(time / 90)));
    else this.glow.setAlpha(0);
  }
}
