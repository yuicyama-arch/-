import Phaser from 'phaser';
import { playSfx, stopSfx } from '../audio/sfx';
import { LEVELS, META, WEAPONS, type WeaponDef, type WeaponId } from '../config/balance';
import { levelPlan } from '../logic/Levels';
import { MAX_LEVEL, WEAPON_IDS, nextStep, weaponAt } from '../logic/Upgrades';
import { advanceWeapon, equipWeapon, loadSave, selectStage, type SaveData } from '../meta/Save';
import { safeArea } from '../ui/safeArea';
import { resolution, useScreenCamera, viewSize } from '../ui/view';
import { GUN_TEX, TEX } from '../world/Textures';

export interface RaidStartData {
  weapon: WeaponId;
  tutorial?: boolean;
}

/** 出撃する。チュートリアルがまだなら、先にそちらを始める */
export function deploy(scene: Phaser.Scene, tutorial = false): void {
  const save = loadSave();
  const data: RaidStartData = { weapon: save.equipped, tutorial: tutorial || !save.tutorialDone };
  // 脱出成功の曲は長いので、すぐ出撃した時に次のランへ持ち越さない
  stopSfx(scene, 'extracted');
  playSfx(scene, 'deploy');
  scene.scene.start('Raid', data);
}

const GAP = 10;
const CARD_TOP = 44;
/** 下の出撃ボタンに使う高さ */
const FOOTER = 72;
/** 強化ボタンの高さ。指で押せる大きさを保つ */
const ACTION_H = 42;
/** レベルを選ぶ矢印ボタンの幅 */
const ARROW_W = 44;

const CURRENCY_TEX = { scrap: TEX.scrap, blueprint: TEX.blueprint } as const;

const NOTES: Record<WeaponId, string> = {
  ar_rhino: '迷ったらこれ\n距離を選ばない',
  smg_hornet: '移動が10%速い\n弾が散りやすい',
  sg_bulldog: '近づけば一撃\n指を離すと撃つ',
  dmr_heron: '貫通 ためて離す\n銃声で敵が集まる',
};

/** 棒グラフで比べる性能 */
const STATS: { label: string; value: (w: WeaponDef) => number }[] = [
  { label: '威力', value: (w) => w.damage * w.pellets },
  { label: '連射', value: (w) => w.fireRate },
  { label: '射程', value: (w) => w.range },
  { label: '装弾', value: (w) => w.magazine },
];
/** 棒の長さの基準。強化しても、ほかの武器の棒が縮まないように最大レベルで揃える */
const STAT_MAX = STATS.map(({ value }) => Math.max(...WEAPON_IDS.map((id) => value(weaponAt(id, MAX_LEVEL)))));

const percent = (ratio: number) => `${Number((ratio * 100).toFixed(1))}%`;

/**
 * 倉庫とロードアウト。武器の解放・強化と、出撃する武器の選択を1画面で行う。
 */
export class LoadoutScene extends Phaser.Scene {
  constructor() {
    super('Loadout');
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0b0d10');
    useScreenCamera(this);
    this.render(loadSave());

    const redraw = () => this.render(loadSave());
    this.scale.on(Phaser.Scale.Events.RESIZE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, redraw));
  }

  /** 画面全体を描き直す。changed は今解放・強化した武器 */
  private render(save: SaveData, changed?: WeaponId): void {
    this.tweens.killAll();
    this.children.removeAll(true);
    const { width, height } = viewSize(this);
    const safe = safeArea();
    const left = Math.max(16, safe.left);
    const right = width - Math.max(16, safe.right);
    const cardW = Math.min(190, (right - left - GAP * (WEAPON_IDS.length - 1)) / WEAPON_IDS.length);
    const cardH = height - CARD_TOP - FOOTER;
    const rowW = cardW * WEAPON_IDS.length + GAP * (WEAPON_IDS.length - 1);
    const rowLeft = (left + right - rowW) / 2;

    this.text(rowLeft, 24, '武器を選ぶ', 18, '#e6edf3', true).setOrigin(0, 0.5);
    const { name, damagePerLevel, bulletSpeedPerLevel, fireIntervalPerLevel } = WEAPONS[save.equipped];
    const gains = [
      `威力+${percent(damagePerLevel)}`,
      ...(bulletSpeedPerLevel > 0 ? [`弾速+${percent(bulletSpeedPerLevel)}`] : []),
      `拡散-${percent(META.spreadPerLevel)}`,
      `リロード-${percent(META.reloadPerLevel)}`,
      ...(fireIntervalPerLevel > 0 ? [`撃つ間隔-${percent(fireIntervalPerLevel)}`] : []),
    ];
    const hint = this.text(rowLeft + 108, 25, `${name} の強化 1Lvごとに\n${gains.join(' ')}`, 12, '#9aa4b2').setOrigin(0, 0.5);
    // 狭い画面では、右の所持数に重ならない大きさまで縮める
    hint.setScale(Math.min(1, (rowW - 108 - 160) / hint.width));
    this.amount(rowLeft + rowW, 24, 'blueprint', save.blueprint);
    this.amount(rowLeft + rowW - 80, 24, 'scrap', save.scrap);

    WEAPON_IDS.forEach((id, i) => this.card(save, id, rowLeft + i * (cardW + GAP) + cardW / 2, cardW, cardH, id === changed));

    const by = height - FOOTER / 2;
    this.button(width / 2, by, 240, 50, 0xf2b532, () => deploy(this));
    this.text(width / 2, by, '出撃', 24, '#0b0d10', true);
    this.button(rowLeft + 50, by, 100, 44, 0x2a2f36, () => {
      playSfx(this, 'tap');
      this.scene.start('Menu');
    });
    this.text(rowLeft + 50, by, 'メニュー', 15, '#e6edf3', true);

    this.stagePicker(save, width / 2 + 120 + GAP, rowLeft + rowW, by);
  }

  /** 出撃するレベルの選択。到達したレベルまで選べる。left〜right の右端に寄せて置く */
  private stagePicker(save: SaveData, left: number, right: number, y: number): void {
    const arrow = (x: number, label: string, to: number) => {
      const enabled = to >= 1 && to <= save.level;
      this.button(x, y, ARROW_W, 44, enabled ? 0x2a2f36 : 0x15191e, () => {
        playSfx(this, enabled ? 'tap' : 'empty');
        if (enabled) this.render(selectStage(to));
      });
      this.text(x, y, label, 16, enabled ? '#e6edf3' : '#4a525d');
    };
    const labelW = Math.min(100, right - left - ARROW_W * 2);
    arrow(right - ARROW_W / 2, '▶', save.stage + 1);
    arrow(right - ARROW_W * 1.5 - labelW, '◀', save.stage - 1);

    const cx = right - ARROW_W - labelW / 2;
    const name = this.text(cx, y - 10, `レベル ${save.stage}`, 16, save.stage === LEVELS.max ? '#ff6a55' : '#e6edf3', true);
    name.setScale(Math.min(1, (labelW - 6) / name.width));
    // 出るスクラップの倍率
    this.add.image(cx - 18, y + 11, TEX.scrap).setScale(0.7);
    this.text(cx - 6, y + 11, `×${levelPlan(save.stage).scrap.toFixed(1)}`, 12, '#b8c1cc').setOrigin(0, 0.5);
  }

  /** 持っている数を、右端を x に揃えて表示する */
  private amount(x: number, y: number, currency: keyof typeof CURRENCY_TEX, value: number): void {
    const label = this.text(x, y, String(value), 17, '#ffffff', true).setOrigin(1, 0.5);
    this.add.image(x - label.width - 18, y, CURRENCY_TEX[currency]);
  }

  private card(save: SaveData, id: WeaponId, x: number, cw: number, ch: number, changed: boolean): void {
    const level = save.weapons[id];
    const locked = level === 0;
    const on = id === save.equipped;
    const def = weaponAt(id, level);
    const faded = locked ? 0.45 : 1;

    const frame = this.add
      .rectangle(x, CARD_TOP + ch / 2, cw, ch, on ? 0x2b2718 : 0x1b1f26)
      .setStrokeStyle(on ? 3 : 1, on ? 0xf2b532 : 0x3a414c)
      .setInteractive({ useHandCursor: true });
    frame.on(Phaser.Input.Events.POINTER_DOWN, () => {
      if (locked) playSfx(this, 'empty');
      else if (!on) {
        playSfx(this, 'tap');
        this.render(equipWeapon(id));
      }
    });

    const x0 = x - cw / 2 + 12;
    const levelText = locked ? '未解放' : level === MAX_LEVEL ? 'MAX' : `Lv${level}`;
    const levelLabel = this.text(x + cw / 2 - 12, CARD_TOP + 18, levelText, 13, locked ? '#9aa4b2' : '#ffffff', true).setOrigin(1, 0.5);
    const name = this.text(x0, CARD_TOP + 18, def.name, 14, '#f2b532', true).setOrigin(0, 0.5).setAlpha(faded);
    // 狭い画面では、レベルに重ならない大きさまで縮める
    name.setScale(Math.min(1, (cw - 24 - levelLabel.width - 6) / name.width));

    // 残りの高さを、銃・性能・説明に分ける
    const top = CARD_TOP + 32;
    const room = ch - 32 - ACTION_H - 12;
    // 銃は暗い色なので、明るい台の上に置く
    this.add.rectangle(x, top + room * 0.12, cw - 24, room * 0.21, 0x77828f).setAlpha(faded);
    const gun = this.add.image(x, top + room * 0.12, GUN_TEX[id]).setAlpha(faded);
    const gunScale = Math.min((cw - 40) / gun.width, (room * 0.19) / gun.height);
    gun.setScale(gunScale);

    const barX = x0 + 32;
    const barW = cw - 24 - 32;
    // 次の強化で伸びる分を、緑で先に見せる
    const upgraded = locked || level === MAX_LEVEL ? null : weaponAt(id, level + 1);
    STATS.forEach(({ label, value }, i) => {
      const y = top + room * (0.32 + i * 0.105);
      const bar = (v: number, color: number) =>
        this.add.rectangle(barX, y, (barW * v) / STAT_MAX[i], 6, color).setOrigin(0, 0.5).setAlpha(faded);
      this.text(x0, y, label, 11, '#9aa4b2').setOrigin(0, 0.5).setAlpha(faded);
      bar(STAT_MAX[i], 0x0b0d10);
      if (upgraded) bar(value(upgraded), 0x5fd08a);
      bar(value(def), 0xe6edf3);
    });
    this.text(x, top + room * 0.85, NOTES[id], 11, '#b8c1cc').setAlign('center').setAlpha(faded);

    this.action(save, id, x, CARD_TOP + ch - ACTION_H / 2 - 8, cw - 16);

    if (changed) {
      this.tweens.add({ targets: gun, scale: { from: gunScale * 1.5, to: gunScale }, duration: 260, ease: 'Back.easeOut' });
      const flash = this.add.rectangle(x, CARD_TOP + ch / 2, cw, ch, 0xffffff, 0.5);
      this.tweens.add({ targets: flash, alpha: 0, duration: 260, onComplete: () => flash.destroy() });
    }
  }

  /** カードの下の、解放・強化ボタン */
  private action(save: SaveData, id: WeaponId, x: number, y: number, w: number): void {
    const next = nextStep(save, id);
    if (!next) {
      this.text(x, y, '最大まで強化済み', 12, '#9aa4b2');
      return;
    }
    const { kind, currency, cost, affordable } = next;
    const fill = !affordable ? 0x23282f : kind === 'unlock' ? 0x2c5f94 : 0x2f7d4f;
    const price = kind === 'unlock' ? `${Math.min(save.blueprint, cost)}/${cost}` : String(cost);
    const parts = [
      this.text(0, y, kind === 'unlock' ? '解放' : '強化', 15, affordable ? '#ffffff' : '#7d8794', true).setOrigin(0, 0.5),
      this.add.image(0, y, CURRENCY_TEX[currency]).setOrigin(0, 0.5).setAlpha(affordable ? 1 : 0.6),
      this.text(0, y, price, 15, affordable ? '#ffffff' : '#ff8a7a', true).setOrigin(0, 0.5),
    ];
    const gap = 8;
    let px = x - (parts.reduce((sum, p) => sum + p.displayWidth, 0) + gap * (parts.length - 1)) / 2;
    for (const p of parts) {
      p.setX(px);
      px += p.displayWidth + gap;
    }

    const bg = this.button(x, y, w, ACTION_H, fill, () => {
      const updated = advanceWeapon(id);
      if (!updated) {
        // 足りない時は、足りないものを揺らして知らせる
        playSfx(this, 'empty');
        this.tweens.add({ targets: parts, x: '+=4', duration: 45, yoyo: true, repeat: 2 });
        return;
      }
      playSfx(this, kind, { detune: kind === 'upgrade' ? (updated.weapons[id] - 2) * 120 : 0 });
      this.render(updated, id);
    });
    this.children.moveBelow(bg, parts[0]);
  }

  private button(x: number, y: number, w: number, h: number, fill: number, onTap: () => void): Phaser.GameObjects.Rectangle {
    return this.add.rectangle(x, y, w, h, fill).setInteractive({ useHandCursor: true }).on(Phaser.Input.Events.POINTER_DOWN, onTap);
  }

  private text(x: number, y: number, text: string, size: number, color: string, bold = false): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { resolution: resolution(), fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: bold ? 'bold' : '', color })
      .setOrigin(0.5);
  }
}
