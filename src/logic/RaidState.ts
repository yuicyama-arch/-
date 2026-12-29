import { EXTRACT, RAID } from '../config/balance';

export type Outcome = 'extracted' | 'dead' | 'timeout' | 'exit';

/** ラン中に拾った物資。脱出するまでは確定しない */
export interface LootBag {
  scrap: number;
  blueprint: number;
}

export interface RaidEvents {
  /** 残り時間の警告が始まった */
  warningStarted: boolean;
  /** 警告音を鳴らすタイミング */
  warningBeep: boolean;
  /** 増援を呼ぶ。値は何組目か(0 は、初めて脱出ゾーンに入った時)。呼ばない時は null */
  waveCalled: number | null;
  /** 脱出まで残り3・2・1秒になった。0 は脱出成功なので含めない */
  extractTick: boolean;
  /** このフレームでランが終わった */
  ended: boolean;
}

/**
 * 1ランの進行(制限時間・脱出・獲得物資・結果)。描画には依存しない。
 */
export class RaidState {
  elapsedMs = 0;
  kills = 0;
  readonly loot: LootBag = { scrap: 0, blueprint: 0 };
  outcome: Outcome | null = null;
  /** 脱出ゾーンに滞在中 */
  extracting = false;

  private extractMs = 0;
  /** 初めて脱出ゾーンに入ってからの時間と、呼んだ増援の組の数 */
  private waveMs = 0;
  private wavesCalled = 0;
  private readonly events: RaidEvents = {
    warningStarted: false,
    warningBeep: false,
    waveCalled: null,
    extractTick: false,
    ended: false,
  };

  get remainingMs(): number {
    return Math.max(0, RAID.durationMs - this.elapsedMs);
  }

  get warning(): boolean {
    return this.remainingMs <= RAID.warningAtMs;
  }

  /** 脱出の進み具合 0〜1 */
  get extractProgress(): number {
    return Math.min(1, this.extractMs / EXTRACT.holdMs);
  }

  step(dtMs: number, inZone: boolean): RaidEvents {
    const e = this.events;
    e.warningStarted = e.warningBeep = e.extractTick = e.ended = false;
    e.waveCalled = null;
    if (this.outcome) return e;

    this.stepTimer(dtMs, e);
    this.stepExtract(dtMs, inZone, e);
    this.stepWaves(dtMs, inZone, e);

    // 同時に満たしたら脱出を優先する
    if (this.extractMs >= EXTRACT.holdMs) this.end('extracted');
    else if (this.remainingMs === 0) this.end('timeout');
    e.ended = this.outcome !== null;
    return e;
  }

  /** ランを終える。すでに終わっていれば何もせず false */
  end(outcome: Outcome): boolean {
    if (this.outcome) return false;
    this.outcome = outcome;
    this.extracting = false;
    return true;
  }

  private stepTimer(dtMs: number, e: RaidEvents): void {
    const wasWarning = this.warning;
    const before = Math.ceil(this.remainingMs / 1000);
    this.elapsedMs += dtMs;
    const after = Math.ceil(this.remainingMs / 1000);
    e.warningStarted = this.warning && !wasWarning;
    if (this.warning && after !== before && after > 0) {
      e.warningBeep = after <= RAID.warningEverySecondFrom || after % RAID.warningBeepEverySec === 0;
    }
  }

  /** 一度始まったら、ゾーンを出ても続ける。出入りで増援を止められないようにするため */
  private stepWaves(dtMs: number, inZone: boolean, e: RaidEvents): void {
    if (this.wavesCalled === 0 && !inZone) return;
    if (this.wavesCalled > 0) this.waveMs += dtMs;
    if (this.waveMs < this.wavesCalled * EXTRACT.waveEveryMs || this.extractMs >= EXTRACT.holdMs) return;
    e.waveCalled = this.wavesCalled++;
  }

  private stepExtract(dtMs: number, inZone: boolean, e: RaidEvents): void {
    this.extracting = inZone;
    if (!inZone) {
      this.extractMs = Math.max(0, this.extractMs - dtMs * EXTRACT.decay);
      return;
    }
    const before = Math.ceil(this.extractMs / 1000);
    this.extractMs += dtMs;
    e.extractTick = Math.ceil(this.extractMs / 1000) !== before && this.extractMs < EXTRACT.holdMs;
  }
}
