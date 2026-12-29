import Phaser from 'phaser';
import { CONTROLS, FEEL, PLAYER } from '../config/balance';
import type { Player } from '../entities/Player';
import { controlHitRadius, controlRadius } from '../input/ControlLayout';
import type { TouchControls } from '../input/TouchControls';
import type { VirtualStick } from '../input/VirtualStick';
import type { LootKind } from '../logic/Loot';
import type { RaidState } from '../logic/RaidState';
import type { MapData } from '../world/MapData';
import { bakeTexture } from '../world/bake';
import { STICK_BASE_RADIUS, TEX } from '../world/Textures';
import { safeArea } from './safeArea';
import { resolution, viewSize } from './view';

const HP_BAR = { w: 170, h: 12 } as const;
/** 画面の端からの余白 */
const MARGIN = 12;
const MINIMAP_SIZE = 84;
const MINIMAP_TEX = 'minimap';
/** 銃声の範囲の丸を描く点の数 */
const NOISE_POINTS = 48;

export interface HudContext {
  controls: TouchControls;
  player: Player;
  raid: RaidState;
  map: MapData;
  /** 有効な脱出ゾーンの中心 */
  zone: { x: number; y: number };
}

/** アイコンと数字の組(撃破数・拾った物資) */
interface Counter {
  icon: Phaser.GameObjects.Image;
  text: Phaser.GameObjects.Text;
  scale: number;
}

/**
 * 画面固定の UI(スティック、体力、残弾、残り時間、物資、ミニマップなど)。
 * 揺れない専用カメラに映るレイヤーへ置く。
 */
export class Hud {
  private leftBase: Phaser.GameObjects.Image;
  private leftKnob: Phaser.GameObjects.Image;
  private rightBase: Phaser.GameObjects.Image;
  private rightKnob: Phaser.GameObjects.Image;
  private readonly cancelRing: Phaser.GameObjects.Arc;
  private leftGuide: Phaser.GameObjects.Image;
  private rightGuide: Phaser.GameObjects.Image;
  private hpBar: Phaser.GameObjects.Graphics;
  private hpShown = -1;
  private counters: Record<'kills' | 'scrap' | 'blueprint', Counter>;
  private timerText: Phaser.GameObjects.Text;
  private banner: Phaser.GameObjects.Text;
  private gateText: Phaser.GameObjects.Text;
  private warnVignette: Phaser.GameObjects.Image;
  private minimap: Phaser.GameObjects.Image;
  /** 今の武器の銃声が届く範囲 */
  private mapNoise: Phaser.GameObjects.Graphics;
  private noiseMs = 0;
  private mapSelf: Phaser.GameObjects.Arc;
  private mapZone: Phaser.GameObjects.Arc;
  private reloadBtn: Phaser.GameObjects.Image;
  private reloadRing: Phaser.GameObjects.Graphics;
  private readonly reloadRadius: number;
  private ammoText: Phaser.GameObjects.Text;
  private reserveText: Phaser.GameObjects.Text;
  private reloadLabel: Phaser.GameObjects.Text;
  private readonly controls: TouchControls;
  private readonly player: Player;
  private vignette: Phaser.GameObjects.Image;
  private fpsText: Phaser.GameObjects.Text;
  private guideText: Phaser.GameObjects.Text;

  constructor(
    private readonly scene: Phaser.Scene,
    layer: Phaser.GameObjects.Layer,
    private readonly ctx: HudContext,
  ) {
    const { player, map } = ctx;
    this.controls = ctx.controls;
    this.player = player;
    const text = (size: number, color: string, bold = false) => {
      const t = scene.add
        .text(0, 0, '', { resolution: resolution(), fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: bold ? 'bold' : '', color })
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
    this.warnVignette = mk(TEX.vignette, 1, 0).setOrigin(0).setDepth(0).setVisible(true);

    const { layout } = this.controls;
    const baseScale = (id: 'move' | 'aim') => controlRadius(layout, id) / STICK_BASE_RADIUS;
    const knobScale = (id: 'move' | 'aim') => (CONTROLS.knobRadius * layout[id].size) / 38;

    // 指を置く目安(押していない時だけ薄く表示)
    this.leftGuide = mk(TEX.base, baseScale('move'), 0.35).setVisible(true);
    this.rightGuide = mk(TEX.base, baseScale('aim'), 0.35).setVisible(true);

    this.leftBase = mk(TEX.base, baseScale('move'), 1);
    this.leftKnob = mk(TEX.knob, knobScale('move'), 1);
    this.rightBase = mk(TEX.base, baseScale('aim'), 1);
    this.rightKnob = mk(TEX.knob, knobScale('aim'), 1);
    this.cancelRing = scene.add.circle(0, 0, this.controls.right.centerRadius).setDepth(4).setVisible(false);
    layer.add(this.cancelRing);

    this.hpBar = scene.add.graphics();
    layer.add(this.hpBar);
    const counter = (key: string, scale: number): Counter => ({
      icon: mk(key, scale, 0.95).setVisible(true),
      text: text(16, '#e6edf3', true).setOrigin(0, 0.5).setText('0'),
      scale,
    });
    this.counters = {
      kills: counter(TEX.killMarker, 0.6),
      scrap: counter(TEX.scrap, 0.9),
      blueprint: counter(TEX.blueprint, 0.9),
    };
    this.fpsText = text(11, '#6b7583');

    this.timerText = text(26, '#ffffff', true).setOrigin(0.5, 0).setStroke('#14171c', 4);
    this.banner = text(22, '#ffffff', true).setOrigin(0.5).setStroke('#14171c', 5).setVisible(false);
    this.gateText = text(30, '#7dffa8', true).setOrigin(0.5).setStroke('#14171c', 5).setVisible(false);

    this.buildMinimapTexture(map);
    this.minimap = mk(MINIMAP_TEX, 1, 0.85).setOrigin(0).setVisible(true);
    this.minimap.setDisplaySize(MINIMAP_SIZE, MINIMAP_SIZE);
    this.mapZone = scene.add.circle(0, 0, 5, 0x5fe08a).setDepth(5);
    this.mapSelf = scene.add.circle(0, 0, 3, 0xf2b532).setDepth(6);
    this.mapNoise = scene.add.graphics().setDepth(4);
    layer.add([this.mapNoise, this.mapZone, this.mapSelf]);
    scene.tweens.add({ targets: this.mapZone, scale: 1.5, alpha: 0.5, duration: 600, yoyo: true, repeat: -1 });

    // リロードボタン(残弾表示を兼ねる)。右スティックを奪わないよう伝播を止める
    this.reloadRadius = controlRadius(layout, 'reload');
    const btnScale = this.reloadRadius / STICK_BASE_RADIUS;
    const hitR = controlHitRadius(layout, 'reload') / btnScale;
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
    this.ammoText = text(Math.round(24 * layout.reload.size), '#ffffff', true).setOrigin(0.5);
    this.reserveText = text(Math.round(12 * layout.reload.size), '#b8c1cc').setOrigin(0.5);
    this.reloadLabel = text(10, '#b8c1cc').setOrigin(0.5).setText('リロード');

    this.guideText = scene.add
      .text(0, 0, '', {
        resolution: resolution(),
        fontFamily: 'system-ui, sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        align: 'center',
        color: '#e6edf3',
        backgroundColor: '#000000aa',
        padding: { x: 12, y: 6 },
      })
      .setDepth(5)
      .setOrigin(0.5, 0)
      .setVisible(false);
    layer.add(this.guideText);

    this.layout();
    scene.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    });
  }

  private layout(): void {
    const { width: w, height: h } = viewSize(this.scene);
    const move = this.controls.position('move');
    const aim = this.controls.position('aim');
    this.leftGuide.setPosition(move.x, move.y);
    this.rightGuide.setPosition(aim.x, aim.y);
    this.vignette.setDisplaySize(w, h);
    this.warnVignette.setDisplaySize(w, h);

    // 横持ちでは切り欠きが左右どちらかに来るので、その分だけ内側へ寄せる
    const safe = safeArea();
    const left = Math.max(MARGIN, safe.left);
    this.hpBar.setPosition(left, MARGIN);
    this.fpsText.setPosition(left, 52);
    let cx = left + 9;
    for (const c of [this.counters.kills, this.counters.scrap, this.counters.blueprint]) {
      c.icon.setPosition(cx, 40);
      c.text.setPosition(cx + 14, 40);
      cx += 62;
    }

    this.timerText.setPosition(w / 2, 6);
    this.guideText.setPosition(w / 2, 44);
    const below = this.guideText.visible ? 44 + this.guideText.height + 20 : 0;
    this.banner.setPosition(w / 2, Math.max(h * 0.21, below));
    this.gateText.setPosition(w / 2, this.banner.y + h * 0.09);
    this.minimap.setPosition(this.minimapLeft(), MARGIN);

    const { x: bx, y: by } = this.controls.position('reload');
    this.reloadBtn.setPosition(bx, by);
    this.reloadRing.setPosition(bx, by);
    const { size } = this.controls.layout.reload;
    this.ammoText.setPosition(bx, by - 5 * size);
    this.reserveText.setPosition(bx, by + 14 * size);
    this.reloadLabel.setPosition(bx, by - this.reloadRadius - 14);
  }

  /** ミニマップの左端。退出ボタンをその隣に置くために公開する */
  minimapLeft(): number {
    return viewSize(this.scene).width - Math.max(MARGIN, safeArea().right) - MINIMAP_SIZE;
  }

  /** 壁だけを薄く描いた地図。マップは1枚なので一度作れば使い回せる */
  private buildMinimapTexture(map: MapData): void {
    if (this.scene.textures.exists(MINIMAP_TEX)) return;
    const px = 3;
    const g = this.scene.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0x0b0d10, 0.7).fillRect(0, 0, map.width * px, map.height * px);
    g.fillStyle(0x8a94a3, 0.75);
    for (const r of map.wallRects()) {
      const k = px / map.tileSize;
      g.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
    }
    bakeTexture(g, MINIMAP_TEX, map.width * px, map.height * px);
    g.destroy();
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

  /** 離すと撃つ武器で、撃つのをやめられる範囲を輪で示す。今離すとやめる時は赤くする */
  private drawCancelRing(): void {
    const { right, fireOnRelease } = this.controls;
    const ring = this.cancelRing.setVisible(fireOnRelease && right.held);
    if (!ring.visible) return;
    ring.setPosition(right.baseX, right.baseY);
    if (right.returned) ring.setStrokeStyle(3, 0xff6a55, 1).setFillStyle(0xff6a55, 0.25);
    else ring.setStrokeStyle(2, 0xffffff, 0.45).setFillStyle();
  }

  /** 被弾した時に画面の縁を赤く光らせる */
  flashHurt(): void {
    this.scene.tweens.killTweensOf(this.vignette);
    this.vignette.setAlpha(FEEL.hurtFlashAlpha);
    this.scene.tweens.add({ targets: this.vignette, alpha: 0, duration: FEEL.hurtFlashMs, ease: 'Quad.easeOut' });
  }

  /** 数字を更新し、アイコンを弾ませる */
  setCounter(name: 'kills' | Exclude<LootKind, 'ammo'>, value: number): void {
    const { icon, text, scale } = this.counters[name];
    text.setText(String(value));
    this.scene.tweens.killTweensOf(icon);
    icon.setScale(scale * 1.6);
    this.scene.tweens.add({ targets: icon, scale, duration: 220, ease: 'Quad.easeOut' });
  }

  /** 画面中央上に短いお知らせを出す */
  showBanner(message: string, color: string, holdMs = 1400): void {
    this.scene.tweens.killTweensOf(this.banner);
    this.banner.setText(message).setColor(color).setVisible(true).setAlpha(1).setScale(1.4);
    this.scene.tweens.add({ targets: this.banner, scale: 1, duration: 140, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: this.banner, alpha: 0, delay: holdMs, duration: 300, onComplete: () => this.banner.setVisible(false) });
  }

  hideBanner(): void {
    this.scene.tweens.killTweensOf(this.banner);
    this.banner.setVisible(false);
  }

  /** 残り時間わずかの間、画面の縁を点滅させる */
  startWarning(): void {
    this.timerText.setColor('#ff6a55');
    this.scene.tweens.add({
      targets: this.warnVignette,
      alpha: FEEL.warningAlpha,
      duration: FEEL.warningPulseMs / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  /** 画面上部の案内を差し替える。出したままになる */
  setGuide(message: string): void {
    this.scene.tweens.killTweensOf(this.guideText);
    this.guideText.setText(message).setVisible(true).setScale(1.2);
    this.scene.tweens.add({ targets: this.guideText, scale: 1, duration: 180, ease: 'Quad.easeOut' });
    // お知らせと重ならないよう、案内の下へずらす
    this.layout();
  }

  update(): void {
    this.drawStick(this.controls.left, this.leftBase, this.leftKnob, this.leftGuide);
    this.drawStick(this.controls.right, this.rightBase, this.rightKnob, this.rightGuide);
    this.drawCancelRing();
    this.drawHp();
    this.drawAmmo();
    this.drawRaid();
    this.fpsText.setText(`${Math.round(this.scene.game.loop.actualFps)} fps ×${Number(resolution().toFixed(2))}`);
  }

  private drawRaid(): void {
    const { raid, map, zone } = this.ctx;
    const sec = Math.ceil(raid.remainingMs / 1000);
    this.timerText.setText(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

    this.gateText.setVisible(raid.waitingGate && !raid.outcome);
    if (raid.waitingGate) this.gateText.setText(`扉が開くまで ${(raid.gateRemainingMs / 1000).toFixed(1)}`);

    const k = MINIMAP_SIZE / map.widthPx;
    const { x, y } = this.minimap;
    this.drawNoise(k);
    // 扉の外へ出ても、地図の縁に残す
    const inside = (v: number) => Phaser.Math.Clamp(v * k, 0, MINIMAP_SIZE);
    this.mapSelf.setPosition(x + inside(this.player.x), y + inside(this.player.y));
    this.mapZone.setPosition(x + zone.x * k, y + zone.y * k);
  }

  /** 銃声が届く範囲を、ミニマップに白い丸で出す。撃つと赤くなる。地図からはみ出す所は、縁で切る */
  private drawNoise(k: number): void {
    this.noiseMs = Math.max(0, this.noiseMs - this.scene.game.loop.delta);
    const color = this.noiseMs > 0 ? 0xff4a3a : 0xffffff;
    const r = this.player.weapon.def.noiseRange * k;
    const inside = (v: number) => Math.min(MINIMAP_SIZE, Math.max(0, v));
    const points: Phaser.Types.Math.Vector2Like[] = [];
    for (let i = 0; i < NOISE_POINTS; i++) {
      const a = (i / NOISE_POINTS) * Math.PI * 2;
      points.push({ x: inside(this.player.x * k + Math.cos(a) * r), y: inside(this.player.y * k + Math.sin(a) * r) });
    }
    this.mapNoise
      .clear()
      .setPosition(this.minimap.x, this.minimap.y)
      .fillStyle(color, this.noiseMs > 0 ? 0.3 : 0.08)
      .fillPoints(points as Phaser.Math.Vector2[], true)
      .lineStyle(1.5, color, this.noiseMs > 0 ? 1 : 0.6)
      .strokePoints(points as Phaser.Math.Vector2[], true, true);
  }

  /** 撃った瞬間に、銃声の範囲を赤くする */
  flashNoise(): void {
    this.noiseMs = FEEL.mapNoiseMs;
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
    this.ammoText.setText(weapon.reloading && weapon.ammo === 0 ? '…' : String(weapon.ammo));
    this.reserveText.setText(String(weapon.reserve)).setTint(weapon.reserve === 0 ? 0xff6a55 : 0xffffff);
    const low = weapon.ammo <= weapon.def.magazine * 0.25;
    this.ammoText.setTint(low && !weapon.reloading ? 0xff6a55 : 0xffffff);
    const ratio = weapon.reloading ? weapon.reloadProgress : weapon.ammo / weapon.def.magazine;
    this.reloadRing.clear();
    drawArc(this.reloadRing, 0, 0, this.reloadRadius + 3, ratio, weapon.reloading ? 0xf2b532 : low ? 0xff6a55 : 0xe6edf3, 4);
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
