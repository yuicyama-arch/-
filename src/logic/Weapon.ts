import type { WeaponDef } from '../config/balance';

/** step の結果。描画・音・弾の生成は呼び出し側で行う */
export interface WeaponStep {
  /** このフレームで撃つ発数 */
  shots: number;
  reloadStarted: boolean;
  reloadFinished: boolean;
}

/**
 * 武器1丁の状態(残弾・拡散・連射間隔・リロード)。描画には依存しない。
 */
export class Weapon {
  ammo: number;
  /** 現在の拡散角(度) */
  spread: number;

  private cooldownMs = 0;
  private reloadLeftMs = 0;
  private reloadRequested = false;
  private readonly result: WeaponStep = { shots: 0, reloadStarted: false, reloadFinished: false };

  constructor(readonly def: WeaponDef) {
    this.ammo = def.magazine;
    this.spread = def.spreadMin;
  }

  get reloading(): boolean {
    return this.reloadLeftMs > 0;
  }

  /** リロードの進み具合 0〜1(リロード中でなければ 0) */
  get reloadProgress(): number {
    return this.reloading ? 1 - this.reloadLeftMs / this.def.reloadMs : 0;
  }

  requestReload(): void {
    this.reloadRequested = true;
  }

  step(dtMs: number, trigger: boolean): WeaponStep {
    const r = this.result;
    r.shots = 0;
    r.reloadStarted = false;
    r.reloadFinished = false;

    if (this.reloading) {
      this.reloadLeftMs -= dtMs;
      if (this.reloadLeftMs <= 0) {
        this.reloadLeftMs = 0;
        this.ammo = this.def.magazine;
        r.reloadFinished = true;
      }
    }

    this.cooldownMs -= dtMs;
    const canFire = trigger && !this.reloading && this.ammo > 0;
    if (canFire) {
      // 余りを次に持ち越し、フレームレートに関係なく連射数を一定に保つ
      const interval = 1000 / this.def.fireRate;
      while (this.cooldownMs <= 0 && this.ammo > 0) {
        this.cooldownMs += interval;
        this.ammo--;
        r.shots++;
      }
    } else {
      this.cooldownMs = Math.max(0, this.cooldownMs);
      this.spread = Math.max(this.def.spreadMin, this.spread - (this.def.spreadRecovery * dtMs) / 1000);
    }

    // 弾切れなら自動でリロードに入る
    const wantsReload = this.reloadRequested || this.ammo === 0;
    this.reloadRequested = false;
    if (wantsReload && !this.reloading && this.ammo < this.def.magazine) {
      this.reloadLeftMs = this.def.reloadMs;
      r.reloadStarted = true;
    }
    return r;
  }

  /** 1発分の弾道のずれ(ラジアン)を返し、反動で拡散を広げる */
  nextShotOffset(rng: () => number): number {
    const half = (this.spread * Math.PI) / 360;
    this.spread = Math.min(this.def.spreadMax, this.spread + this.def.spreadPerShot);
    return (rng() * 2 - 1) * half;
  }
}
