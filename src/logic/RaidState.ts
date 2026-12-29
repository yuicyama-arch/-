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
  /** 脱出ゾーンを初めて踏んだ */
  alarmStarted: boolean;
  /** 増援を呼ぶ。値は何組目か(0 は、警報が鳴り終わった時)。呼ばない時は null */
  waveCalled: number | null;
  /** 扉が開くまで残り3・2・1秒になった */
  gateTick: boolean;
  /** 扉が開いた */
  gateOpened: boolean;
  /** 外へ出たので、扉が閉まり始めた */
  gateClosing: boolean;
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

  /** 初めて脱出ゾーンを踏んでからの時間。踏むまでは null */
  private alarmMs: number | null = null;
  /** 外へ出てからの時間。出るまでは null */
  private leaveMs: number | null = null;
  private wavesCalled = 0;
  private readonly events: RaidEvents = {
    warningStarted: false,
    warningBeep: false,
    alarmStarted: false,
    waveCalled: null,
    gateTick: false,
    gateOpened: false,
    gateClosing: false,
    ended: false,
  };

  get remainingMs(): number {
    return Math.max(0, RAID.durationMs - this.elapsedMs);
  }

  get warning(): boolean {
    return this.remainingMs <= RAID.warningAtMs;
  }

  /** 警報が鳴っている間 */
  get alarming(): boolean {
    return this.alarmMs !== null && this.alarmMs < EXTRACT.alarmMs;
  }

  /** 踏んだ後、扉が開くのを待っている間 */
  get waitingGate(): boolean {
    return this.alarmMs !== null && this.alarmMs < EXTRACT.gateMs;
  }

  get gateOpen(): boolean {
    return this.alarmMs !== null && this.alarmMs >= EXTRACT.gateMs;
  }

  /** 扉が開くまでの残り時間 */
  get gateRemainingMs(): number {
    return Math.max(0, EXTRACT.gateMs - (this.alarmMs ?? 0));
  }

  /** 外へ出た後。脱出は決まっていて、扉が閉まり切ると脱出成功になる */
  get leaving(): boolean {
    return this.leaveMs !== null;
  }

  /** 結果が決まっていて、もう操作も攻撃も受け付けない */
  get settled(): boolean {
    return this.leaving || this.outcome !== null;
  }

  /** onZone は脱出ゾーンの中、outside は扉を抜けてマップの外にいるか */
  step(dtMs: number, onZone: boolean, outside: boolean): RaidEvents {
    const e = this.events;
    e.warningStarted = e.warningBeep = e.alarmStarted = e.gateTick = e.gateOpened = e.gateClosing = e.ended = false;
    e.waveCalled = null;
    if (this.outcome) return e;
    if (this.leaveMs !== null) {
      this.stepLeave(this.leaveMs, dtMs, e);
      return e;
    }

    this.stepTimer(dtMs, e);
    this.stepGate(dtMs, onZone, e);

    // 同時に満たしたら脱出を優先する
    if (this.gateOpen && outside) this.leaveMs = 0;
    else if (this.remainingMs === 0) this.end('timeout');
    e.ended = this.outcome !== null;
    return e;
  }

  /** ランを終える。すでに終わっていれば何もせず false */
  end(outcome: Outcome): boolean {
    if (this.outcome) return false;
    this.outcome = outcome;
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

  /** 外へ出たら時計は止まる。扉が閉まり切るのを待って、脱出成功にする */
  private stepLeave(before: number, dtMs: number, e: RaidEvents): void {
    const { leaveClearMs, gateSlideMs, closedHoldMs } = EXTRACT;
    const now = before + dtMs;
    this.leaveMs = now;
    e.gateClosing = before < leaveClearMs && now >= leaveClearMs;
    e.ended = now >= leaveClearMs + gateSlideMs + closedHoldMs && this.end('extracted');
  }

  /** 一度踏んだら、ゾーンを出ても進む。扉は、外へ出るまで開いたまま */
  private stepGate(dtMs: number, onZone: boolean, e: RaidEvents): void {
    if (this.alarmMs === null) {
      if (!onZone) return;
      this.alarmMs = 0;
      e.alarmStarted = true;
      return;
    }
    const before = this.gateRemainingMs;
    this.alarmMs += dtMs;
    const after = this.gateRemainingMs;
    e.gateOpened = before > 0 && after === 0;
    const sec = Math.ceil(after / 1000);
    e.gateTick = sec !== Math.ceil(before / 1000) && sec > 0 && sec <= EXTRACT.gateTickFrom;
    if (this.alarmMs >= EXTRACT.alarmMs + this.wavesCalled * EXTRACT.waveEveryMs) e.waveCalled = this.wavesCalled++;
  }
}
