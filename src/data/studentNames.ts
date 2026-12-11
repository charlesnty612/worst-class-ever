import type { MatchState, StudentEntity } from '../types/game';

/**
 * 捣蛋学生可见名池（2026-12-11 改名批次）。
 *
 * 旧版在 GameEngine 里写死「大壮 / 阿强 / 小胖 / 皮皮」，用户反馈太土。
 * 这里换成校园轻喜剧路线的抽象昵称：以状态 / 绰号为主而非正经人名，
 * 不使用真实艺人、网红姓名，不带攻击性称呼。
 *
 * 分配规则：开局用种子 RNG 从池中不放回抽 count 个（池长 24 ≥ 人数上限 4），
 * 结果写进 StudentEntity.name 后同局不再变化。HUD、事件提示、结算名单
 * 全部读同一实体字段（或经 studentDisplayLabel），保证同局稳定且处处一致；
 * 每开新一局用 nameSeed（App 每局新取）重新抽名，因此不同局会出现不同组合；
 * 只有捣蛋学生有可见姓名；NPC 同学沿用统称「同学」，不强行新增名字。
 */
export const STUDENT_NAME_POOL: readonly string[] = [ // 24 个抽象昵称（见文件头注释）
  '困困后桌',
  '草稿纸君',
  '作业失踪人口',
  '三秒热度',
  '牛奶糖护卫',
  '自动下课铃',
  '橡皮屑收藏家',
  '铅笔盒老板',
  '值日表逃犯',
  '水杯占位员',
  '课间冲刺选手',
  '借笔记专业户',
  '同桌遮挡板',
  '试卷守护者',
  '提神薄荷糖',
  '午休困难户',
  '橡皮擦刺客',
  '改正液学徒',
  '书包挂件',
  '校服拉链侠',
  '小卖部情报员',
  '作业本包工头',
  '下课倒计时员',
  '圆规收藏癖',
];

/**
 * 从名字池不放回抽 count 个名字（Fisher-Yates 洗牌取前 count 个）。
 * rng 应由开局种子派生（见 GameEngine），保证同种子可复现、不同局有变化；
 * 不得在渲染 / HUD 刷新时调用本函数（那会让同局名字漂移）。
 */
export function drawStudentNames(count: number, rng: () => number): string[] {
  if (count > STUDENT_NAME_POOL.length) {
    throw new Error(
      '捣蛋学生人数超过名字池长度：count=' + count + '，pool=' + STUDENT_NAME_POOL.length,
    );
  }
  const pool = [...STUDENT_NAME_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, count);
}

/**
 * 每开一局由 App 调用一次，取一个新种子只给名字抽取用（nameSeed）。
 * 只在开局效果里调用，不得在渲染 / HUD 刷新时调用。与玩法种子分开，
 * 因此换名不会扰动老师 AI 等已标定的随机流。
 */
export function randomMatchSeed(): number {
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

/**
 * 学生显示标签的唯一规则：学生模式显示实体名；老师模式只显示座位号。
 * 实体内部始终存有 name（驱动、事件定位需要），但展示层在老师模式下
 * 不得直接读 name，否则座位号匿名约定会被绕过。
 */
export function studentDisplayLabel(
  s: Pick<StudentEntity, 'name' | 'seatIndex'>,
  playerRole: MatchState['playerRole'],
): string {
  return playerRole === 'teacher' ? '座位 ' + (s.seatIndex + 1) : s.name;
}
