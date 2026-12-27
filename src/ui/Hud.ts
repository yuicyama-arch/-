import Phaser from 'phaser';
import { CONTROLS, FEEL, PLAYER } from '../config/balance';
import type { Player } from '../entities/Player';
import type { TouchControls } from '../input/TouchControls';
import type { VirtualStick } from '../input/VirtualStick';
import { TEX } from '../world/Textures';

const HP_BAR = { x: 12, y: 12, w: 170, h: 12 } as const;

/**
 * 画面固定の UI(スティック、体力、残弾、リロードボタン、被弾の赤い縁)。
 * 揺れない専用カメラに映るレイヤーへ置く。
 */
export class Hud {
  private leftBase: Phaser.GameObjects.Image;
  private leftKnob: Phaser.GameObjects.Image;
  private rightBase: Phaser.GameObjects.Image;
  private rightKnob: Phaser.GameObjects.Image;
  private leftGuide: Phaser.GameObjects.Image;
  private rightGuide: Phaser.GameObjects.Image;
  private hpBar: Phaser.GameObjects.Graphics;
  private hpShown = -1;
  private killIcon: Phaser.GameObjects.Image;
  private killText: Phaser.GameObjects.Text;
  private reloadBtn: Phaser.GameObjects.Image;
  private reloadRing: Phaser.GameObjects.Graphics;
  private ammoText: Phaser.GameObjects.Text;
  private ammoLabel: Phaser.GameObjects.Text;
  private vignette: Phaser.GameObjects.Image;
  private fpsText: Phaser.GameObjects.Text;
  private hintText: Phaser.GameObjects.Text;
  private hintShownUntil: number;

  constructor(
    private readonly scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
    private readonly controls: TouchControls,
    private readonly player: Player,
  ) {
    const text = (size: number, color: string, bold = false) => {
      const t = scene.add
        .text(0, 0, '', { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: bold ? 'bold' : '', color })
        .setDepth(5);
      layer.add(t);
      return t;
    };
    const mk = (key: string, scale: number, alpha: number) => {
      const img = scene.add.image(0, 0, key).setDepth(4).setScale(scale).setAlpha(alpha).setVisible(false);
      layer.add(img);
      return img;
    };

    this.vignette = mk(TEX.vignette, 1, 0).setOrigin(0).setDepth(0).setVisible(true);

    const baseScale = (CONTROLS.stickRadius + CONTROLS.knobRadius * 0.5) / 78;
    const knobScale = CONTROLS.knobRadius / 38;

    // 指を置く目安(押していない時だけ薄く表示)
    this.leftGuide = mk(TEX.base, baseScale, 0.35).setVisible(true);
    this.rightGuide = mk(TEX.base, baseScale, 0.35).setVisible(true);

    this.leftBase = mk(TEX.base, baseScale, 1);
    this.leftKnob = mk(TEX.knob, knobScale, 1);
    this.rightBase = mk(TEX.base, baseScale, 1);
    this.rightKnob = mk(TEX.knob, knobScale, 1);

    this.hpBar = scene.add.graphics().setPosition(HP_BAR.x, HP_BAR.y);
    layer.add(this.hpBar);
    this.killIcon = mk(TEX.killMarker, 0.6, 0.9).setPosition(HP_BAR.x + 9, 40).setVisible(true);
    this.killText = text(16, '#e6edf3', true).setPosition(HP_BAR.x + 24, 30).setText('0');
    this.fpsText = text(11, '#6b7583').setPosition(HP_BAR.x + HP_BAR.w + 10, HP_BAR.y - 1);

    // リロードボタン(残弾表示を兼ねる)。右スティックを奪わないよう伝播を止める
    const btnScale = CONTROLS.reloadButtonRadius / 78;
    const hitR = CONTROLS.reloadButtonHitRadius / btnScale;
    this.reloadBtn = mk(TEX.base, btnScale, 1).setVisible(true);
    this.reloadBtn.setInteractive(new Phaser.Geom.Circle(80, 80, hitR), Phaser.Geom.Circle.Contains);
    this.reloadBtn.on(
      Phaser.Input.Events.POINTER_DOWN,
      (_p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        player.weapon.requestReload();
      },
    );
    this.reloadRing = scene.add.graphics().setDepth(5);
    layer.add(this.reloadRing);
    this.ammoText = text(24, '#ffffff', true).setOrigin(0.5);
    this.ammoLabel = text(10, '#b8c1cc').setOrigin(0.5).setText('RELOAD');

    this.hintText = scene.add
      .text(0, 0, '左: 移動   右: ドラッグで照準+射撃', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '16px',
        color: '#e6edf3',
        backgroundColor: '#00000066',
        padding: { x: 12, y: 6 },
      })
      .setDepth(5)
      .setOrigin(0.5, 0);
    layer.add(this.hintText);
    this.hintShownUntil = scene.time.now + 4000;

    this.layout();
    scene.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    });
  }

  private layout(): void {
    const w = this.scene.scale.width;
    const h = this.scene.scale.height;
    this.leftGuide.setPosition(CONTROLS.stickGuideSideMargin, h - CONTROLS.stickGuideBottomMargin);
    this.rightGuide.setPosition(w - CONTROLS.stickGuideSideMargin, h - CONTROLS.stickGuideBottomMargin);
    this.hintText.setPosition(w / 2, 10);
    this.vignette.setDisplaySize(w, h);

    const bx = w - CONTROLS.reloadButtonRight;
    const by = h - CONTROLS.reloadButtonBottom;
    this.reloadBtn.setPosition(bx, by);
    this.reloadRing.setPosition(bx, by);
    this.ammoText.setPosition(bx, by - 4);
    this.ammoLabel.setPosition(bx, by + 15);
  }

  private drawStick(stick: VirtualStick, base: Phaser.GameObjects.Image, knob: Phaser.GameObjects.Image, guide: Phaser.GameObjects.Image): void {
    if (stick.held) {
      base.setVisible(true).setPosition(stick.baseX, stick.baseY);
      knob.setVisible(true).setPosition(stick.knobX, stick.knobY);
      guide.setVisible(false);
    } else {
      base.setVisible(false);
      knob.setVisible(false);
      guide.setVisible(true);
    }
  }

  /** 被弾した時に画面の縁を赤く光らせる */
  flashHurt(): void {
    this.scene.tweens.killTweensOf(this.vignette);
    this.vignette.setAlpha(FEEL.hurtFlashAlpha);
    this.scene.tweens.add({ targets: this.vignette, alpha: 0, duration: FEEL.hurtFlashMs, ease: 'Quad.easeOut' });
  }

  setKills(kills: number): void {
    this.killText.setText(String(kills));
    this.scene.tweens.killTweensOf(this.killIcon);
    this.killIcon.setScale(1);
    this.scene.tweens.add({ targets: this.killIcon, scale: 0.6, duration: 220, ease: 'Quad.easeOut' });
  }

  update(time: number): void {
    this.drawStick(this.controls.left, this.leftBase, this.leftKnob, this.leftGuide);
    this.drawStick(this.controls.right, this.rightBase, this.rightKnob, this.rightGuide);
    this.drawHp();
    this.drawAmmo();
    this.fpsText.setText(`${Math.round(this.scene.game.loop.actualFps)} fps`);
    if (this.hintShownUntil > 0 && time > this.hintShownUntil) {
      this.hintShownUntil = 0;
      this.scene.tweens.add({ targets: this.hintText, alpha: 0, duration: 400, onComplete: () => this.hintText.setVisible(false) });
    }
  }

  private drawHp(): void {
    const hp = Math.ceil(this.player.hp);
    if (hp === this.hpShown) return;
    this.hpShown = hp;
    const ratio = hp / PLAYER.hp;
    const { w, h } = HP_BAR;
    this.hpBar
      .clear()
      .fillStyle(0x000000, 0.5)
      .fillRect(-2, -2, w + 4, h + 4)
      .fillStyle(ratio > 0.35 ? 0x5fd07a : 0xe2574a)
      .fillRect(0, 0, w * ratio, h);
  }

  private drawAmmo(): void {
    const { weapon } = this.player;
    this.ammoText.setText(weapon.reloading ? '…' : String(weapon.ammo));
    const low = weapon.ammo <= weapon.def.magazine * 0.25;
    this.ammoText.setTint(low && !weapon.reloading ? 0xff6a55 : 0xffffff);
    const ratio = weapon.reloading ? weapon.reloadProgress : weapon.ammo / weapon.def.magazine;
    this.reloadRing.clear();
    drawArc(this.reloadRing, 0, 0, CONTROLS.reloadButtonRadius + 3, ratio, weapon.reloading ? 0xf2b532 : low ? 0xff6a55 : 0xe6edf3, 4);
  }
}

/** 真上から時計回りの円形ゲージ */
export function drawArc(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, ratio: number, color: number, width: number): void {
  if (ratio <= 0) return;
  const start = -Math.PI / 2;
  g.lineStyle(width, color, 1).beginPath();
  g.arc(x, y, r, start, start + Math.PI * 2 * Math.min(1, ratio));
  g.strokePath();
}
