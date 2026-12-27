import { TUTORIAL } from '../config/balance';

export type TutorialStep = 'move' | 'crate' | 'fight' | 'reload' | 'extract';

/** チュートリアルを進める条件に使う、ここまでの行動 */
export interface TutorialFacts {
  movedPx: number;
  cratesOpened: number;
  kills: number;
  /** リロードした、または弾が満タン */
  reloaded: boolean;
}

const STEPS: { id: TutorialStep; done: (f: TutorialFacts) => boolean }[] = [
  { id: 'move', done: (f) => f.movedPx >= TUTORIAL.movePx },
  { id: 'crate', done: (f) => f.cratesOpened > 0 },
  { id: 'fight', done: (f) => f.kills > 0 },
  { id: 'reload', done: (f) => f.reloaded },
  { id: 'extract', done: () => false },
];

/**
 * チュートリアルの進み具合。順番どおりでなくても、済んだことは飛ばす。
 */
export class Tutorial {
  private index = 0;

  get current(): TutorialStep {
    return STEPS[this.index].id;
  }

  /** 次の案内に進んだら true */
  step(facts: TutorialFacts): boolean {
    const before = this.index;
    while (STEPS[this.index].done(facts)) this.index++;
    return this.index > before;
  }
}
