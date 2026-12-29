import { SETUP, TUTORIAL, type EnemyKind } from '../config/balance';
import type { MapData, TilePos } from '../world/MapData';
import type { Squad } from './Levels';

/** 1ラン分の配置。壁の形は変えず、マップ上の候補地から毎回選ぶ */
export interface RaidSetup {
  spawn: TilePos;
  /** 脱出ゾーンの中心。扉の真ん中に合わせるので、タイルの半分の位置になることがある */
  extract: TilePos;
  /** 脱出の扉にする、外周の壁 */
  gate: TilePos[];
  squads: { at: TilePos; members: readonly EnemyKind[] }[];
  crates: TilePos[];
  milcrates: TilePos[];
}

type Exit = Pick<RaidSetup, 'extract' | 'gate'>;

/** 扉を置ける場所のすべて。四方の外周の壁のうち、手前に脱出ゾーンが丸ごと収まる所 */
export function exits(map: MapData): Exit[] {
  const found: Exit[] = [];
  const { width: w, height: h } = map;
  // along は壁に沿う位置、depth は壁からの深さ(0 が壁)
  const sides: { length: number; at: (along: number, depth: number) => TilePos }[] = [
    { length: w, at: (along, depth) => ({ tx: along, ty: depth }) },
    { length: w, at: (along, depth) => ({ tx: along, ty: h - 1 - depth }) },
    { length: h, at: (along, depth) => ({ tx: depth, ty: along }) },
    { length: h, at: (along, depth) => ({ tx: w - 1 - depth, ty: along }) },
  ];
  for (const { length, at } of sides) {
    for (let i = 2; i + 3 < length; i++) {
      const open = [-1, 0, 1, 2].every((a) => [1, 2, 3].every((d) => {
        const { tx, ty } = at(i + a, d);
        return map.tiles[ty][tx] === 'floor';
      }));
      if (open) found.push({ extract: at(i + 0.5, 2), gate: [at(i, 0), at(i + 1, 0)] });
    }
  }
  return found;
}

/** チュートリアルの、毎回同じ配置 */
export function tutorialSetup(map: MapData): RaidSetup {
  const { spawn, crate, enemy } = map.tutorial;
  const far = (e: Exit) => Math.hypot(e.extract.tx - map.tutorial.extract.tx, e.extract.ty - map.tutorial.extract.ty);
  const exit = exits(map).reduce((best, e) => (far(e) < far(best) ? e : best));
  return { spawn, ...exit, squads: [{ at: enemy, members: TUTORIAL.enemies }], crates: [crate], milcrates: [] };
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
  const [{ extract, gate }] = shuffle(exits(map).filter((e) => dist(e.extract, spawn) >= SETUP.spawnToExtract), rng);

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
    gate,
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
