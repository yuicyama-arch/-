import { LEVELS, type EnemyEntry, type EnemyKind, type SpotArea } from '../config/balance';

export interface Squad {
  area: SpotArea;
  members: readonly EnemyKind[];
}

/** 敵の攻撃の激しさ。balance.ts の値に掛ける倍率 */
export interface Threat {
  damage: number;
  /** 発見してから交戦に入るまでの時間 */
  reaction: number;
  /** 攻撃と攻撃の間の時間 */
  interval: number;
}

/** 1つのレベルの内容 */
export interface LevelPlan {
  squads: Squad[];
  /** 脱出を始めた時に1回だけ湧く増援 */
  wave: EnemyKind[];
  threat: Threat;
  /** 出るスクラップの倍率 */
  scrap: number;
}

export function levelPlan(level: number): LevelPlan {
  const present = (entries: readonly EnemyEntry[]) => entries.filter(([, from]) => level >= from).map(([kind]) => kind);
  const t = (level - 1) / (LEVELS.max - 1);
  const scale = (atMax: number) => 1 + (atMax - 1) * t;
  const { damage, reaction, interval } = LEVELS.atMax;
  return {
    squads: LEVELS.squads.map(({ area, members }) => ({ area, members: present(members) })).filter((s) => s.members.length > 0),
    wave: present(LEVELS.wave),
    threat: { damage: scale(damage), reaction: scale(reaction), interval: scale(interval) },
    scrap: 1 + LEVELS.scrap.perLevel * Math.max(0, level - LEVELS.scrap.baseUntil),
  };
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
