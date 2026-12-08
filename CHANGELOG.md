# CHANGELOG

## v0.5.0 — Slice 0（脚手架 + 教室白盒 + 双层物理与寻路）

### 计划变更
- `DESIGN_PLAN.md` 升到 v2.1：修 16 项（感知规则自相矛盾、桌底可见性错误断言、罚站区位置、目标分与罚站时长数值、门系统、PointerLock 规避参数、R3F 选型理由等），排期改为垂直切片优先。详见方案 §0 变更记录。
- Slice 0 实测后回写：新增 D11（课桌前挡板）、D12（PointerLock 降级模式）、D13（匍匐采样点建议），并新增 §11 实测结论。

### 新增
- 工程骨架：Vite 8 + React 19 + TypeScript 7 + three 0.187 + Vitest 5。
- `src/types/game.ts`：全局类型（移除 `DoorEntity`，新增 `desk_panel` 标签）。
- `src/data/maps.ts`：教室 + 走廊布局、碰撞盒（含课桌前挡板）、座位表、可玩区域判定。
- `src/core/Physics3D.ts`：3D AABB 移动碰撞（Y 区间重叠为准）+ Slab 射线 + 可见比例。
- `src/core/DualLayerGridNav.ts`：双层 A*（格边长 0.125m，8 邻域禁斜穿墙角，路径拉直）。
- `src/core/Visibility.ts`：各姿态采样点高度 + 距离衰减。
- `src/core/GameEngine.ts`：固定步长主循环（1/60s，dt 钳制 0.05s）。
- `src/renderer/*`：白盒场景、课桌 InstancedMesh、PointerLock 输入 + 降级模式。
- `src/App.tsx`：调试 HUD（位置 / 姿态 / 眼高 / 网格可走性 / 视角 / FPS）+ 进入浮层。
- `tests/`：map / physics3d / nav / walkthrough 四组共 **39 项**无头测试。

### 实测结论
- 桌底可见性存在几何不变量：头部被挡当且仅当 `d ≥ 0.1165·E`；**越远的老师看得越深**，「桌底 = 不可见」不成立。
- 无挡板时桌底在正面几乎不提供隐蔽 ⇒ 引入课桌前挡板。
- PointerLock 在内置浏览器拿不到 ⇒ 引入降级模式，否则该环境下游戏完全不可玩。

### 已知未验证
- 真实 PointerLock 路径（本环境无法取得锁定）。
- 真实「按住键 / 按住鼠标」事件（自动化库无 down/up，用合成事件验证了处理逻辑）。
