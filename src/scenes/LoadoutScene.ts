import Phaser from 'phaser';
import { DEFAULT_WEAPON, WEAPONS, type WeaponDef, type WeaponId } from '../config/balance';
import { safeArea } from '../ui/safeArea';
import { GUN_TEX } from '../world/Textures';

export interface RaidStartData {
  weapon: WeaponId;
}

const IDS = Object.keys(WEAPONS) as WeaponId[];
const GAP = 10;
/** 選んだ武器を、アプリを開いている間だけ覚えておくキー */
const LAST_WEAPON = 'lastWeapon';

const NOTES: Record<WeaponId, string> = {
  ar_rhino: '迷ったらこれ\n距離を選ばない',
  smg_hornet: '移動が10%速い\n弾が散りやすい',
  sg_bulldog: '近づけば一撃\n1発ずつ装填',
  dmr_heron: '貫通 動くとため撃ち\n撃つと全敵にバレる',
};

/** 棒グラフで比べる性能 */
const STATS: { label: string; value: (w: WeaponDef) => number }[] = [
  { label: '威力', value: (w) => w.damage * w.pellets },
  { label: '連射', value: (w) => w.fireRate },
  { label: '射程', value: (w) => w.range },
  { label: '装弾', value: (w) => w.magazine },
];

/**
 * ロードアウト選択。武器を1つ選んで出撃する。
 */
export class LoadoutScene extends Phaser.Scene {
  constructor() {
    super('Loadout');
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor('#0b0d10');
    this.text(width / 2, height * 0.08, '武器を選ぶ', 20, '#e6edf3', true);

    const safe = safeArea();
    const left = Math.max(16, safe.left);
    const cardW = Math.min(190, (width - left - Math.max(16, safe.right) - GAP * (IDS.length - 1)) / IDS.length);
    const cardH = height * 0.6;
    const cy = height * 0.45;
    const firstX = width / 2 - ((cardW + GAP) * (IDS.length - 1)) / 2;

    let selected: WeaponId = this.registry.get(LAST_WEAPON) ?? DEFAULT_WEAPON;
    const frames = new Map<WeaponId, Phaser.GameObjects.Rectangle>();
    const select = (id: WeaponId) => {
      selected = id;
      this.registry.set(LAST_WEAPON, id);
      for (const [key, frame] of frames) {
        const on = key === id;
        frame.setFillStyle(on ? 0x2b2718 : 0x1b1f26).setStrokeStyle(on ? 3 : 1, on ? 0xf2b532 : 0x3a414c);
      }
    };
    IDS.forEach((id, i) => {
      const x = firstX + i * (cardW + GAP);
      const frame = this.add.rectangle(x, cy, cardW, cardH).setInteractive({ useHandCursor: true });
      frame.on(Phaser.Input.Events.POINTER_DOWN, () => select(id));
      frames.set(id, frame);
      this.card(WEAPONS[id], x, cy - cardH / 2, cardW, cardH);
    });
    select(selected);

    const btn = this.add.rectangle(width / 2, height * 0.88, 240, 54, 0xf2b532).setInteractive({ useHandCursor: true });
    this.text(width / 2, height * 0.88, '出撃', 24, '#0b0d10', true);
    btn.once(Phaser.Input.Events.POINTER_DOWN, () => {
      const data: RaidStartData = { weapon: selected };
      this.scene.start('Raid', data);
    });
  }

  private card(w: WeaponDef, x: number, top: number, cw: number, ch: number): void {
    this.text(x, top + ch * 0.1, w.name, 15, '#f2b532', true);
    // 銃は暗い色なので、明るい台の上に置く
    this.add.rectangle(x, top + ch * 0.25, cw - 24, 34, 0x77828f);
    this.add.image(x, top + ch * 0.25, GUN_TEX[w.id]).setScale(2.4);

    const x0 = x - cw / 2 + 12;
    const barX = x0 + 32;
    const barW = cw - 24 - 32;
    STATS.forEach(({ label, value }, i) => {
      const y = top + ch * (0.42 + i * 0.095);
      const max = Math.max(...IDS.map((id) => value(WEAPONS[id])));
      this.text(x0, y, label, 11, '#9aa4b2').setOrigin(0, 0.5);
      this.add.rectangle(barX, y, barW, 6, 0x0b0d10).setOrigin(0, 0.5);
      this.add.rectangle(barX, y, barW * (value(w) / max), 6, 0xe6edf3).setOrigin(0, 0.5);
    });
    this.text(x, top + ch * 0.88, NOTES[w.id], 11, '#b8c1cc').setAlign('center');
  }

  private text(x: number, y: number, text: string, size: number, color: string, bold = false): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: bold ? 'bold' : '', color })
      .setOrigin(0.5);
  }
}
