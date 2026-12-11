/**
 * 偷吃任务的花样（纯表现层）：同一个「偷吃」任务里换着吃，**不改时长 / 分数 / 声波**。
 *
 * 第几次得手吃第几种：第一次一定是干脆面（任务本来就叫「偷吃干脆面」），之后按列表轮换。
 * 四名捣蛋学生各自计数，所以过一会儿每个人手里的东西就不一样了。
 */
export type FoodId = 'noodle' | 'spicy' | 'chips' | 'sausage' | 'soda' | 'gum';

export interface FoodDef {
  id: FoodId;
  name: string;
}

export const FOODS: readonly FoodDef[] = [
  { id: 'noodle', name: '干脆面' },
  { id: 'spicy', name: '辣条' },
  { id: 'chips', name: '薯片' },
  { id: 'sausage', name: '烤肠' },
  { id: 'soda', name: '汽水' },
  { id: 'gum', name: '泡泡糖' },
];

/** 第 eatCount 次偷吃吃的是哪种（eatCount 从 0 起；负数按模回绕，-1 = 最后一种）。 */
export function foodIndexFor(eatCount: number): number {
  const n = FOODS.length;
  const k = Number.isFinite(eatCount) ? Math.floor(eatCount) : 0;
  return ((k % n) + n) % n;
}

export function foodOf(eatCount: number): FoodDef {
  return FOODS[foodIndexFor(eatCount)];
}

