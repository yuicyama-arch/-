import Phaser from 'phaser';
import { playSfx } from '../audio/sfx';
import { LEVELS } from '../config/balance';
import type { LootBag, Outcome } from '../logic/RaidState';
import { WEAPON_IDS, nextStep } from '../logic/Upgrades';
import { loadSave } from '../meta/Save';
import { resolution, useScreenCamera, viewSize } from '../ui/view';
import { TEX } from '../world/Textures';
import { deploy } from './LoadoutScene';

export interface ResultData {
  outcome: Outcome;
  elapsedMs: number;
  kills: number;
  /** このランで拾った物資(脱出に失敗していれば没収済み) */
  loot: LootBag;
  /** 反映後の倉庫 */
  stash: LootBag;
  tutorial: boolean;
  /** 出撃したレベル */
  stage: number;
  /** このランで、到達したレベルが上がった */
  levelUp: boolean;
}

const TITLES: Record<Outcome, { text: string; color: string }> = {
  extracted: { text: '脱出成功', color: '#7dffa8' },
  dead: { text: '死亡', color: '#ff6a55' },
  timeout: { text: '時間切れ', color: '#ff6a55' },
  exit: { text: '撤退', color: '#e6edf3' },
};

/** 撃ちながら終わった時に、押した指でそのまま画面を飛ばさないための待ち時間 */
const TAP_GUARD_MS = 500;
/** 物資1種類を数え上げる時間 */
const COUNT_MS = 700;

/**
 * リザルト。獲得・没収した物資、撃破数、タイムを表示する。
 */
export class ResultScene extends Phaser.Scene {
  constructor() {
    super('Result');
  }

  create(data: ResultData): void {
    const { width, height } = viewSize(this);
    const cx = width / 2;
    this.cameras.main.setBackgroundColor('#0b0d10');
    useScreenCamera(this);
    const secured = data.outcome === 'extracted';
    const title = data.tutorial && data.outcome === 'exit' ? { text: '練習終了', color: '#e6edf3' } : TITLES[data.outcome];

    this.label(cx, height * 0.13, title.text, 34, title.color, true);
    this.label(cx, height * 0.25, secured ? '物資を倉庫に入れた' : '拾った物資は没収(武器と倉庫はそのまま)', 14, '#9aa4b2');

    this.lootRow(cx - 90, height * 0.4, TEX.scrap, data.loot.scrap, secured, 250);
    this.lootRow(cx + 90, height * 0.4, TEX.blueprint, data.loot.blueprint, secured, 250 + COUNT_MS);

    const sec = Math.floor(data.elapsedMs / 1000);
    const time = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    this.label(cx, height * 0.55, `${data.tutorial ? '' : `レベル ${data.stage}    `}撃破 ${data.kills}    タイム ${time}`, 17, '#e6edf3');
    this.label(cx, height * 0.64, `倉庫  スクラップ ${data.stash.scrap}   設計図のかけら ${data.stash.blueprint}`, 13, '#9aa4b2');

    if (data.levelUp) this.label(cx, height * 0.71, `レベル ${data.stage + 1} に上がった。敵が強くなる`, 14, '#ffb04a', true);
    else if (data.tutorial) {
      // 練習にはレベルがない
    } else if (secured && data.stage === LEVELS.max) this.label(cx, height * 0.71, '最高レベルをクリアした!', 14, '#ffb04a', true);
    else if (!secured && data.stage > 1) this.label(cx, height * 0.71, 'レベルは下がらない。武器・倉庫の画面で、低いレベルも選べる', 13, '#9aa4b2');

    this.button(cx - 125, height * 0.83, 220, data.tutorial && loadSave().tutorialDone ? '本番に出撃' : 'もう一度出撃', 0xf2b532, '#0b0d10', () => deploy(this));
    // 解放・強化できる武器があれば、色と文字で知らせる
    const save = loadSave();
    const kinds = WEAPON_IDS.map((id) => nextStep(save, id)).filter((n) => n?.affordable).map((n) => n?.kind);
    const canUnlock = kinds.includes('unlock');
    const label = canUnlock ? '解放できる!' : kinds.length > 0 ? '強化できる!' : '武器・倉庫';
    const fill = canUnlock ? 0x2c5f94 : kinds.length > 0 ? 0x2f7d4f : 0x2a2f36;
    this.button(cx + 58, height * 0.83, 122, label, fill, '#ffffff', () => this.go('Loadout'));
    this.button(cx + 187, height * 0.83, 112, 'メニュー', 0x2a2f36, '#e6edf3', () => this.go('Menu'));
  }

  private go(scene: string): void {
    playSfx(this, 'tap');
    this.scene.start(scene);
  }

  private label(x: number, y: number, text: string, size: number, color: string, bold = false): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { resolution: resolution(), fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, fontStyle: bold ? 'bold' : '', color })
      .setOrigin(0.5);
  }

  /** 0 から数え上げる。没収の時は、数え上げずに赤で示す */
  private lootRow(x: number, y: number, icon: string, amount: number, secured: boolean, delay: number): void {
    const img = this.add.image(x - 34, y, icon).setScale(1.6);
    const text = this.label(x, y, secured || amount === 0 ? '0' : `-${amount}`, 30, secured ? '#ffffff' : '#ff6a55', true).setOrigin(0, 0.5);
    text.setX(x - 10);
    if (!secured) {
      img.setAlpha(0.5);
      return;
    }
    if (amount === 0) return;

    let shown = 0;
    this.tweens.addCounter({
      from: 0,
      to: amount,
      delay,
      duration: Math.min(COUNT_MS, 120 + amount * 40),
      ease: 'Quad.easeOut',
      onUpdate: (tween) => {
        const value = Math.round(tween.getValue() ?? 0);
        if (value === shown) return;
        shown = value;
        text.setText(String(value));
        // 進むほど音程を上げる
        playSfx(this, 'count', { detune: (value / amount) * 900 });
      },
      onComplete: () => {
        text.setText(String(amount));
        this.tweens.add({ targets: [text, img], scale: '*=1.3', duration: 90, yoyo: true, ease: 'Quad.easeOut' });
      },
    });
  }

  private button(x: number, y: number, w: number, text: string, fill: number, color: string, onTap: () => void): void {
    const bg = this.add.rectangle(x, y, w, 56, fill).setAlpha(0.4);
    const label = this.label(x, y, text, w > 200 ? 20 : 16, color, true).setAlpha(0.4);
    this.time.delayedCall(TAP_GUARD_MS, () => {
      bg.setAlpha(1).setInteractive({ useHandCursor: true }).once(Phaser.Input.Events.POINTER_DOWN, onTap);
      label.setAlpha(1);
    });
  }
}
