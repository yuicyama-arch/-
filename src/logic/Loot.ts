import { LOOT, type LootSource } from '../config/balance';

export type LootKind = 'scrap' | 'ammo' | 'blueprint';

export interface LootDrop {
  kind: LootKind;
  amount: number;
}

/** 箱や敵から出る物資を抽選する。magazine は装備中の武器の装弾数、scrapScale はスクラップの量の倍率 */
export function rollLoot(source: LootSource, magazine: number, scrapScale: number, rng: () => number): LootDrop[] {
  const table = LOOT[source];
  const drops: LootDrop[] = [];

  const [min, max] = table.scrap;
  const base = min + Math.floor(rng() * (max - min + 1));
  // 端数は確率で切り上げる。少ない量でも、平均すると倍率どおりに増える
  let left = Math.floor(base * scrapScale + rng());
  for (let pieces = table.scrapPieces; pieces > 0; pieces--) {
    // 端数を残さず、だいたい等分する
    const amount = Math.round(left / pieces);
    left -= amount;
    if (amount > 0) drops.push({ kind: 'scrap', amount });
  }

  const ammo = Math.round(magazine * table.ammoMags);
  if (ammo > 0) drops.push({ kind: 'ammo', amount: ammo });
  if (rng() < table.blueprintChance) drops.push({ kind: 'blueprint', amount: 1 });
  return drops;
}
