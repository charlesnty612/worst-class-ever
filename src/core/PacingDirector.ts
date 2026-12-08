import { PACING } from '../data/teachers';
import { randRange } from './rng';

/**
 * 课堂节拍器：保证 AI 老师「讲课—板书—巡视」循环，
 * 从而给学生稳定的整活窗口期，避免双方干瞪眼死锁。
 */
export class PacingDirector {
  /** 距上次写板书的秒数（写板书期间不累计） */
  timeSinceBoard = 0;
  /** 本次写板书已进行秒数 */
  boardElapsed = 0;
  /** 回马枪发生在本次写板书的第几秒；null = 本次不回马枪 */
  feintAt: number | null = null;

  private readonly rng: () => number;
  private readonly feintProb: number;

  constructor(rng: () => number, feintProb: number) {
    this.rng = rng;
    this.feintProb = feintProb;
  }

  tick(dt: number, writing: boolean): void {
    if (writing) {
      this.boardElapsed += dt;
    } else {
      this.timeSinceBoard += dt;
    }
  }

  /** 是否必须回讲台写板书 */
  boardDue(stamina: number): boolean {
    return this.timeSinceBoard >= PACING.boardDutyMaxSec || stamina < 25;
  }

  beginBoard(): number {
    this.timeSinceBoard = 0;
    this.boardElapsed = 0;
    // 回马枪概率**只由难度档与随机数决定**，与玩家状态无关
    this.feintAt = this.rng() < this.feintProb ? PACING.feintAfterSec : null;
    return randRange(this.rng, PACING.boardMinSec, PACING.boardMaxSec);
  }

  nextPatrolDuration(): number {
    return randRange(this.rng, PACING.patrolMinSec, PACING.patrolMaxSec);
  }

  /** 是否已到回马枪时刻（持续为真，直到本段板书结束）。 */
  feintDue(): boolean {
    return this.feintAt !== null && this.boardElapsed >= this.feintAt;
  }
}
