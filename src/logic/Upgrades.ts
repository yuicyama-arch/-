import { META, WEAPONS, type WeaponDef, type WeaponId } from '../config/balance';

/** 武器ごとの強化レベル。0 は未解放 */
export type WeaponLevels = Record<WeaponId, number>;

/** 強化と解放に使う持ち物 */
export interface Stash {
  scrap: number;
  blueprint: number;
  weapons: WeaponLevels;
}

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const MAX_LEVEL = META.upgradeCosts.length + 1;

/** 武器に対して次にできること。最大まで強化済みなら null */
export interface NextStep {
  kind: 'unlock' | 'upgrade';
  currency: 'scrap' | 'blueprint';
  cost: number;
  affordable: boolean;
}

export function nextStep(stash: Stash, id: WeaponId): NextStep | null {
  const level = stash.weapons[id];
  if (level >= MAX_LEVEL) return null;
  const kind = level === 0 ? 'unlock' : 'upgrade';
  const currency = level === 0 ? 'blueprint' : 'scrap';
  const cost = level === 0 ? META.unlockBlueprints : META.upgradeCosts[level - 1];
  return { kind, currency, cost, affordable: stash[currency] >= cost };
}

/** 支払って次の段階へ進める。足りない・最大なら何も変えずに false を返す */
export function advance(stash: Stash, id: WeaponId): boolean {
  const next = nextStep(stash, id);
  if (!next?.affordable) return false;
  stash[next.currency] -= next.cost;
  stash.weapons[id]++;
  return true;
}

/** 強化を反映した武器の性能。未解放の武器は Lv1 として扱う */
export function weaponAt(id: WeaponId, level: number): WeaponDef {
  const def = WEAPONS[id];
  const steps = Math.max(0, level - 1);
  const spread = 1 - META.spreadPerLevel * steps;
  return {
    ...def,
    damage: def.damage * (1 + def.damagePerLevel * steps),
    bulletSpeed: def.bulletSpeed * (1 + def.bulletSpeedPerLevel * steps),
    fireRate: def.fireRate / (1 - def.fireIntervalPerLevel * steps),
    reloadMs: def.reloadMs * (1 - META.reloadPerLevel * steps),
    spreadMin: def.spreadMin * spread,
    spreadMax: def.spreadMax * spread,
    spreadPerShot: def.spreadPerShot * spread,
  };
}
