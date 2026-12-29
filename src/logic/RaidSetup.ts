import { SETUP, TUTORIAL, type EnemyKind } from '../config/balance';
import type { MapData, TilePos } from '../world/MapData';
import type { Squad } from './Levels';

/** 1ラン分の配置。壁の形は変えず、マップ上の候補地から毎回選ぶ */
export interface RaidSetup {
  spawn: TilePos;
  extract: TilePos;
  squads: { at: TilePos; members: readonly EnemyKind[] }[];
  crates: TilePos[];
  milcrates: TilePos[];
}

/** チュートリアルの、毎回同じ配置 */
export function tutorialSetup(map: MapData): RaidSetup {
  const { spawn, extract, crate, enemy } = map.tutorial;
  return { spawn, extract, squads: [{ at: enemy, members: TUTORIAL.enemies }], crates: [crate], milcrates: [] };
}

/** lastSpawn は前回の開始位置。続けて同じ場所から始まらないように外す */
export function rollSetup(map: MapData, plan: readonly Squad[], lastSpawn: TilePos | null, rng: () => number): RaidSetup {
  const dist = (a: TilePos, b: TilePos) => Math.hypot(a.tx - b.tx, a.ty - b.ty) * map.tileSize;

  /** 条件に合う候補から count 個選ぶ。互いの間隔が取れなければ、間隔を詰めて選び直す */
  const pick = (from: readonly TilePos[], count: number, gap: number, ok: (p: TilePos) => boolean, taken: readonly TilePos[] = []): TilePos[] => {
    const pool = shuffle(from.filter(ok), rng);
    for (let g = gap; ; g = g > map.tileSize ? g * 0.85 : 0) {
      const picked: TilePos[] = [];
      for (const p of pool) {
        if (picked.length === count) break;
        if ([...taken, ...picked].every((o) => dist(o, p) > g || (g === 0 && o !== p))) picked.push(p);
      }
      if (picked.length === count || g === 0) return picked;
    }
  };

  const [spawn] = pick(map.spawns, 1, 0, (p) => !(lastSpawn && dist(p, lastSpawn) === 0));
  // 脱出ゾーンは、丸ごと収まる開けた床ならどこにでも出る
  const open = (p: TilePos) => [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => map.tiles[p.ty + dy]?.[p.tx + dx] === 'floor'));
  const [extract] = pick(map.floors, 1, 0, (p) => dist(p, spawn) >= SETUP.spawnToExtract && open(p));

  const farEnough = (min: number) => (p: TilePos) => dist(p, spawn) >= min && dist(p, extract) >= SETUP.enemyToExtract;
  const squads: RaidSetup['squads'] = [];
  for (const area of ['center', 'outer', 'sniper'] as const) {
    const groups = plan.filter((s) => s.area === area && (area === 'sniper' || s.members.length > 1));
    const sniper = area === 'sniper';
    const spots = pick(
      map.enemySpots[area],
      groups.length,
      sniper ? SETUP.sniperGap : SETUP.squadGap,
      farEnough(sniper ? SETUP.sniperToSpawn : SETUP.squadToSpawn),
      sniper ? [] : squads.map((s) => s.at),
    );
    spots.forEach((at, i) => squads.push({ at, members: groups[i].members }));
  }

  // 1体だけの敵は、候補地ではなく、空いた床に散らばらせる
  const middle = { tx: (map.width - 1) / 2, ty: (map.height - 1) / 2 };
  for (const area of ['center', 'outer'] as const) {
    const alone = plan.filter((s) => s.area === area && s.members.length === 1);
    const inArea = (p: TilePos) => dist(p, middle) <= SETUP.centerRadius === (area === 'center');
    const ok = farEnough(SETUP.squadToSpawn);
    pick(map.floors, alone.length, SETUP.aloneGap, (p) => inArea(p) && ok(p), squads.map((s) => s.at)).forEach((at, i) =>
      squads.push({ at, members: alone[i].members }),
    );
  }

  const offZone = (p: TilePos) => dist(p, extract) >= SETUP.crateToExtract;
  return {
    spawn,
    extract,
    squads,
    crates: pick(map.crateSpots, SETUP.crates, SETUP.crateGap, offZone),
    milcrates: pick(map.milcrateSpots, SETUP.milcrates, SETUP.milcrateGap, offZone),
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
