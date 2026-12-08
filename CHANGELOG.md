# CHANGELOG

## v0.5.0 — 修正：开局朝向面向黑板与老师（2026-12-08）

### 修正
- **开局视角背对黑板和老师**：`maps.ts` 里 `facingY: Math.PI` 的注释写「面向 -z（黑板）」，
  但引擎朝向约定是 `forward = (-sin yaw, -cos yaw)`，yaw = π 实际朝 +z（教室后墙）。
  后台桌面前台 Chrome 实测：开局只看到课桌向远处延伸、门洞在右侧，看不到讲台和老师。
- 修法：新增 `SEAT_FACING_YAW = 0` 作为**学生朝向的唯一事实源**，
  `SeatDef.facingY` / `IDLE_INPUT.yaw` / 学生初始 `rotationY` / `InputController.yaw` 全部改为引用它。
- **老师朝向未改**：老师初始 `rotationY = π`（面向全班 +z）、`TeacherAI` 的回马枪与扫视朝向保持不变，
  并由测试看守，防止后续误改。

### 测试
- 新增 `tests/facing.test.ts`（6 项）：
  - 每个座位课桌都在学生正前方，且 `facingY` 与常量一致；
  - 朝前走到底撞黑板墙（z = 0）而不是后墙；
  - 开局讲台（老师）在学生前方视野内（cos > 0.7）——直接钉住本次回归；
  - `InputController` 开局 yaw 与学生朝向一致（node 环境下用最小 window/document stub）；
  - 老师开局仍面向全班且与学生朝向相反。
- 全量 **68 项**无头测试绿（62 → 68），`npm run build` 通过。
- **标定数字逐位不变**：greedy 240s 上限仍为 `3480,3360,3480,3480,3360,3360,3480,3360`，
  达标用时也完全一致 ⇒ 证明 AI 感知不读学生朝向，改朝向不影响仿真。

### 实测结论更新（后台桌面前台 Chrome）
- PointerLock 真实路径跑通；前两次失败是驱动点击后归还前台焦点所致，非游戏缺陷。
- 帧率恒定 32 FPS，且与渲染负载无关（窗口缩到 1/6 面积仍是 32）
  ⇒ 上限来自后台桌面虚拟显示，**不能当作游戏性能指标**。
- 真实键盘边沿输入（F）生效；抓捕链路在实时渲染下完整跑通。

### 已知未验证
- 按住类输入（W / E / 右键）：驱动 `computer_key` 无按住能力，点按落在两帧之间，19 次 W 位移为 0。
- PointerLock 下的鼠标转视角：`computer_drag` 走绝对坐标，Chrome 锁定态读原始输入增量，未产生视角变化。
- **本次朝向修正未在浏览器复验**：证据链是「`tests/facing.test.ts` 断言几何关系」+
  「上一轮已实测 `input.yaw` 改变会正确转动相机」。需要截图确认时得再开一次后台桌面 Chrome，
  期间用户自己无法打开 Chrome。

## v0.5.0 — Slice 1（最小完整对局：1 学生 + 1 AI 老师 + 1 任务）

### 计划变更
- 新增 D14（板书承诺期覆盖整个 `write_board` 状态）、D15（回马枪看完转讲台扫视）、D16（开溜窗口按 §3.2-4 字面语义）。三条都是**把实现改回方案原文**，不是新增规则。
- 新增 §12 Slice 1 实测结论。
- D3 标注 3900 为 4 人局值；单人局目标分由仿真标定为 **2400**。

### 新增
- `src/data/tasks.ts`：任务表（偷吃干脆面 4s / +120 / 5.5m 声波）。
- `src/data/teachers.ts`：三档难度与全部数值常量（移动、体力、粉笔、节拍、罚站、怀疑度、听觉阈值）。
- `src/core/rng.ts`（mulberry32）、`SoundBus`、`ProjectileSystem`（粉笔抛物线）、`PacingDirector`、`TaskSystem`、`DetentionSystem`、`World` 接口。
- `src/ai/TeacherAI.ts`：节拍状态机 + 10Hz 射线感知 + 听觉排查 + 粉笔点射 + 押送。
- `src/core/headless.ts`：无头整局仿真与 4 种策略玩家（greedy / escapee / reckless / passive）。
- `tests/matchsim.test.ts`、`tests/teacherai.test.ts`、`tests/engine.test.ts`。
- UI：Slice 1 HUD（时间 / 捣蛋分 / 暴露度 / 老师体力 / 任务进度 / 罚站倒计时 / 开溜读条）、结算页与「再来一局」、老师低模与粉笔渲染。
- `index.html` 内联图标，消除 favicon 404。

### 测试
- **62 项**无头测试全绿（map / nav / physics3d / walkthrough / matchsim / teacherai / engine）。
- `npm run build`（`tsc --noEmit && vite build`）通过。

### 修掉的缺陷（均由实测发现）
- **板书承诺期不存在**：承诺期只覆盖「已站上讲台在写」，老师每 14s 进一次板书状态、同一 tick 就被咬碎声拽回 ⇒ 240s 内 17 次板书合计仅 16s，回马枪 0 次触发，**六个种子结果逐位相同**。修正后板书 92~101s，回马枪正常触发，种子方差恢复。
- **回马枪语义与状态图不符**：原本回头看完继续写，现按 §4.1 状态图转讲台扫视。
- **开溜窗口被走路时间吃掉**：额外要求「确实在写」砍掉 1.65~4.65s 路程，罚站 25% 必死；改回方案字面语义后 16/16 局开溜成功。
- **开局讲台扫视被整个跳过**：`stateDuration` 初始为 0 且 `setState` 对同状态是 no-op。
- **高刷屏丢键**：144Hz 下落在 0-tick 帧的 C / F 边沿输入被丢弃，现暂存到下一帧。
- **端坐时手放桌面被看见也涨怀疑度**（书堆只挡正面）⇒ 改为只有手抬到嘴边且可见才算异常。
- **`investigate` 到位后立刻离开** ⇒ 老师站在学生旁边却背对着他；现到位后转身盯看 2.5s。

### 实测结论
- 目标分标定（16 种子 × 240s）：greedy 下限 3360 / 均值 3435；escapee 下限 2680 / 均值 3010（16/16 局开溜成功）；reckless 与 passive 均为 0。
- 浏览器实测跑通整条链路：吃面 → 暴露 → 粉笔击晕 → 抓捕 → 押送 → 罚站 → 开溜（120 → 40 分）→ 退场 → 结算页 → 再来一局；C / F 姿态切换与 0-tick 帧不丢键均验证通过。
- 控制台除 favicon 404（已修）外无报错。

### 已知未验证
- **实时帧率与手感**：内置浏览器标签组故意挂在后台，`requestAnimationFrame` 被 Chrome 按 1Hz 节流（实测 `setTimeout` 3 秒 201 次 vs rAF 间隔 1000ms）。Slice 0 记录的「60 FPS」本轮无法复现，不沿用。
- 真实 PointerLock 路径（本环境取不到锁定）。
- 真实「按住键 / 按住鼠标」物理输入（本轮为合成 DOM 事件，但走的是应用自己的监听器）。
- 目标分对真人是否合适：仿真无真人失误模型，greedy 胜率 100% 只说明目标分低于上限。

### 后续 TODO
- Slice 2：24 NPC + 3 AI 队友 + `Tab` 切人 + 拍肩解救 + 第二任务 + v0.5 四件道具 + 正式 HUD（Tailwind / Zustand）。
- 回马枪对开溜是一票否决（实测读条在 92% 被打断），Slice 2 引入队友后需重新评估是否过重。
- 罚站目前「盯住板书窗口按住 E 必能溜掉」，牙齿不足，需在 v0.5 真人试玩后调参。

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
