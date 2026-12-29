import { LEVELS, type EnemyEntry, type EnemyKind, type EnemySkill, type SpotArea, type ThreatScale } from '../config/balance';

export interface Squad {
  area: SpotArea;
  members: readonly EnemyKind[];
}

/** 敵の手強さ。balance.ts の値に掛ける倍率と、覚えている動き */
export interface Threat extends Readonly<Record<ThreatScale, number>> {
  /** 覚えている動き */
  skills: Readonly<Record<EnemySkill, boolean>>;
}

/** 1つのレベルの内容 */
export interface LevelPlan {
  squads: Squad[];
  /** 脱出を始めた時に湧く増援。先頭の組はすぐに、続きの組は時間をおいて湧く */
  waves: EnemyKind[][];
  threat: Threat;
  /** 出るスクラップの倍率 */
  scrap: number;
}

export function levelPlan(level: number): LevelPlan {
  const present = (entries: readonly EnemyEntry[]) => entries.filter(([, from]) => level >= from).map(([kind]) => kind);
  const { from, shares, more } = LEVELS.waveSplit;
  const [low, mid, high] = LEVELS.scaleAt;
  const scale = ([easy, normal, hard]: readonly [number, number, number]) =>
    level < mid ? easy + ((normal - easy) * (level - low)) / (mid - low) : normal + ((hard - normal) * (level - mid)) / (high - mid);
  return {
    squads: LEVELS.squads.map(({ area, members }) => ({ area, members: present(members) })).filter((s) => s.members.length > 0),
    waves: level >= from ? [...split(present(LEVELS.wave), shares), ...more.map((kinds) => [...kinds])] : [present(LEVELS.wave)],
    threat: {
      ...mapValues(LEVELS.scale, scale),
      skills: mapValues(LEVELS.skills, (from) => level >= from),
    },
    scrap: 1 + LEVELS.scrap.perLevel * Math.max(0, level - LEVELS.scrap.baseUntil),
  };
}

/** 割合どおりの組に、先頭から分ける。端数は四捨五入し、合計は変えない */
function split<T>(all: readonly T[], shares: readonly number[]): T[][] {
  let sum = 0;
  const ends = shares.map((share) => Math.round(all.length * (sum += share)));
  return ends.map((end, i) => all.slice(ends[i - 1] ?? 0, end));
}

function mapValues<K extends string, A, B>(from: Readonly<Record<K, A>>, f: (value: A) => B): Record<K, B> {
  return Object.fromEntries(Object.entries<A>(from).map(([k, v]) => [k, f(v)])) as Record<K, B>;
}

/** 到達したレベルと、次に出撃するレベル */
export interface LevelProgress {
  /** 到達した最高のレベル。ここまでなら自由に選べる */
  level: number;
  /** 次に出撃するレベル */
  stage: number;
}

/** cleared のレベルをクリアした。到達した最高のレベルなら次へ進み、進んだら true を返す */
export function clearLevel(progress: LevelProgress, cleared: number): boolean {
  if (cleared !== progress.level || progress.level >= LEVELS.max) return false;
  progress.level++;
  progress.stage = progress.level;
  return true;
}
