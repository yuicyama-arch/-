import type { WeaponDef } from '../config/balance';

/** 引き金の状態 */
export interface WeaponInput {
  /** 狙って撃っている */
  firing: boolean;
  /** オートエイムで撃とうとしている。ためを待たずに撃つ */
  autoFire: boolean;
  /** 撃たずにためている(離した時に autoFire になる) */
  holding: boolean;
  moving: boolean;
}

/** step の結果。描画・音・弾の生成は呼び出し側で行う */
export interface WeaponStep {
  /** このフレームで撃つ発数 */
  shots: number;
  /** 撃つ弾の威力(倍率)。ため切らずに撃った時だけ 1 未満 */
  power: number;
  chargeStarted: boolean;
  reloadStarted: boolean;
  reloadFinished: boolean;
  /** 1発ずつ込める武器で、1発入った */
  shellLoaded: boolean;
  /** 弾が1発もない状態で引き金を引いた瞬間 */
  dryFire: boolean;
}

/**
 * 武器1丁の状態(残弾・予備弾・拡散・連射間隔・リロード)。描画には依存しない。
 */
export class Weapon {
  ammo: number;
  /** 予備弾 */
  reserve: number;
  /** 現在の拡散角(度) */
  spread: number;

  private chargedMs = 0;
  private cooldownMs = 0;
  private reloadLeftMs = 0;
  private reloadRequested = false;
  private triggerHeld = false;
  private readonly result: WeaponStep = { shots: 0, power: 1, chargeStarted: false, reloadStarted: false, reloadFinished: false, shellLoaded: false, dryFire: false };

  constructor(readonly def: WeaponDef) {
    this.ammo = def.magazine;
    this.reserve = def.reserve;
    this.spread = def.spreadMin;
  }

  get reloading(): boolean {
    return this.reloadLeftMs > 0;
  }

  /** リロードの進み具合 0〜1(リロード中でなければ 0) */
  get reloadProgress(): number {
    if (!this.reloading) return 0;
    const step = 1 - this.reloadLeftMs / this.reloadStepMs;
    return this.def.reloadPerShell ? (this.ammo + step) / this.def.magazine : step;
  }

  get charging(): boolean {
    return this.chargedMs > 0;
  }

  /** ための進み具合 0〜1 */
  get chargeProgress(): number {
    return this.charging ? Math.min(1, this.chargedMs / this.def.chargeMs) : 0;
  }

  /** 撃たずにためをやめる */
  cancelCharge(): void {
    this.chargedMs = 0;
  }

  /** 1回の装填にかかる時間 */
  private get reloadStepMs(): number {
    return this.def.reloadPerShell ? this.def.reloadMs / this.def.magazine : this.def.reloadMs;
  }

  addReserve(rounds: number): void {
    this.reserve += rounds;
  }

  requestReload(): void {
    this.reloadRequested = true;
  }

  step(dtMs: number, input: WeaponInput): WeaponStep {
    const { autoFire, holding, moving } = input;
    const trigger = input.firing || autoFire;
    const r = this.result;
    r.shots = 0;
    r.power = 1;
    r.chargeStarted = r.reloadStarted = r.reloadFinished = r.shellLoaded = false;
    const pressed = trigger && !this.triggerHeld;
    this.triggerHeld = trigger;
    r.dryFire = pressed && this.ammo === 0 && this.reserve === 0;

    // 弾が残っていれば、引き金を引き直した時にリロードをやめて撃てる。
    // 押し続けている間はやめない(撃ちながらリロードボタンを押した時に、込められなくなるため)
    if (pressed && this.ammo > 0) this.reloadLeftMs = 0;
    if (this.reloading) this.stepReload(dtMs, r);

    this.cooldownMs -= dtMs;
    const loaded = !this.reloading && this.ammo > 0;
    const interval = 1000 / this.def.fireRate;
    if (trigger && loaded) {
      // 余りを次に持ち越し、フレームレートに関係なく連射数を一定に保つ
      while (this.cooldownMs <= 0 && this.ammo > 0 && (autoFire || this.charged(dtMs, moving, r))) {
        if (autoFire) {
          r.power = this.powerNow(moving);
          this.chargedMs = 0;
        }
        this.cooldownMs += interval;
        this.ammo--;
        r.shots++;
      }
    } else {
      if (holding) {
        r.chargeStarted = !this.charging && moving;
        this.chargedMs += dtMs;
      } else if (!trigger) {
        if (this.charging && loaded) {
          // ため切る前に離した。操作が無視されたように感じないよう、弱い弾を出す
          r.power = this.powerNow(moving);
          this.cooldownMs = interval;
          this.ammo--;
          r.shots = 1;
        }
        this.chargedMs = 0;
      }
      this.cooldownMs = Math.max(0, this.cooldownMs);
      this.spread = Math.max(this.def.spreadMin, this.spread - (this.def.spreadRecovery * dtMs) / 1000);
    }

    // 弾切れなら自動でリロードに入る
    const wantsReload = this.reloadRequested || this.ammo === 0;
    this.reloadRequested = false;
    if (wantsReload && !this.reloading && this.reserve > 0 && this.ammo < this.def.magazine) {
      this.reloadLeftMs = this.reloadStepMs;
      this.chargedMs = 0;
      r.reloadStarted = true;
    }
    return r;
  }

  /**
   * index 番目の弾の、照準からのずれ(ラジアン)。
   * 散弾は扇を等分した区画に1つずつ散らし、運で片寄らないようにする。
   */
  aimOffset(index: number, rng: () => number): number {
    const across = (index + rng()) / this.def.pellets;
    return ((across * 2 - 1) * this.spread * Math.PI) / 360;
  }

  /** 1発撃った反動で拡散を広げる */
  recoil(): void {
    this.spread = Math.min(this.def.spreadMax, this.spread + this.def.spreadPerShot);
  }

  /** いま撃った時の威力(倍率) */
  private powerNow(moving: boolean): number {
    return moving && this.chargedMs < this.def.chargeMs ? this.def.quickPower : 1;
  }

  /** 撃てる状態か。ためが要る武器では、移動中にためを進める */
  private charged(dtMs: number, moving: boolean, r: WeaponStep): boolean {
    if (this.def.chargeMs > 0 && moving) {
      r.chargeStarted = !this.charging;
      this.chargedMs += dtMs;
      if (this.chargedMs < this.def.chargeMs) {
        this.cooldownMs = 0;
        return false;
      }
    }
    this.chargedMs = 0;
    return true;
  }

  private stepReload(dtMs: number, r: WeaponStep): void {
    this.reloadLeftMs -= dtMs;
    if (this.reloadLeftMs > 0) return;
    const room = this.def.magazine - this.ammo;
    const loaded = Math.min(this.def.reloadPerShell ? 1 : room, room, this.reserve);
    this.ammo += loaded;
    this.reserve -= loaded;
    if (this.def.reloadPerShell && this.ammo < this.def.magazine && this.reserve > 0) {
      r.shellLoaded = true;
      this.reloadLeftMs += this.reloadStepMs;
    } else {
      this.reloadLeftMs = 0;
      r.reloadFinished = true;
    }
  }
}
