# `worst-class-ever` 代码审查与修复报告

- **审查对象**：`charlesnty612/worst-class-ever`（基线 `master@e3b8f9d`，版本 `v1.0.1`）
- **审查日期**：2026-12-09
- **技术栈**：React 19 + Three.js 0.187 + Zustand 5 + Tailwind CSS 4 + TypeScript 7 + Vite 8 + Vitest 5
- **修复状态**：本次 PR 已全部完成 P0 / P1 / P2 修复，新增 7 项专项回归测试并通过全量 19 个测试文件（161/161 用例）与生产构建验证。

---

## 一、总体架构评价

项目核心工程底座非常扎实：
- **渲染与逻辑解耦**：`GameEngine` 支持确定性无头仿真（`mulberry32` + 固定 `1/60s` 步长），使 32 种子标定门禁（`matchsim` / `teachersim` / `calibrate-teacher`）得以在 CI 与本地稳定运行。
- **感知公平性**：AI 老师与 CCTV 共用 `Visibility.ts` 的 `suspicionRate`，严格只读取几何事实（`handRaised` / `headLowered` / `isPeeking`），避免了作弊式全知 AI。
- **安全与隐私**：纯客户端离线运行，无外部网络请求、无硬编码密钥、无危险 DOM 注入。

本次审查共定位 **3 项 P0（核心玩法机制失效/破坏平衡）**、**5 项 P1（明显视听/事件/物理缺陷）** 与 **2 项 P2（React 渲染与热路径分配优化）**，均已在本 PR 中完成修复。

---

## 二、问题明细与修复方案

### P0（阻塞性玩法与平衡缺陷）

#### P0-1：匍匐「桌底偷玩手机（`phone`）」任务为死代码，无法触发
- **位置**：`src/core/GameEngine.ts`（`updatePlayerStudent` / `updateAiStudent`）
- **根因**：`TaskSystem.taskFor('crawling')` 已实现 `phone` 任务（6s / +160 分），HUD 也在匍匐态提示「按住 E 桌底玩手机」，但 `GameEngine` 在 `walking` 与 `crawling` 分支中均固定传入 `this.tasks.tick(s, dt, false)`，导致玩家与 AI 在匍匐按住 `E` 时永远不会推进该任务。
- **修复**：在 `updatePlayerStudent` 与 `updateAiStudent` 的 `walking`/`crawling` 分支中改为传入 `s.posture === 'crawling' && input.interact`（以及 `intent.interact`）。

#### P0-2：隐身喷雾在追击阶段失效，且 AI 老师丢失视线后仍可隔空投掷粉笔
- **位置**：`src/ai/TeacherAI.ts`（`hasLineOfSight` / `updateChase`）
- **根因**：`Visibility.ts` 中的 `suspicionRate` 已检查 `s.invisibleTimer > 0`，但 `TeacherAI.hasLineOfSight` 漏检该字段；一旦老师进入 `chase`，即使玩家喷洒隐身喷雾，`hasLineOfSight` 仍返回 `true`，导致 `lostSight` 永远清零。同时 `updateChase` 投掷粉笔时未校验 `this.lostSight === 0`。
- **修复**：
  1. 在 `hasLineOfSight` 入口增加 `if (s.invisibleTimer > 0) return false;`。
  2. 在 `updateChase` 投掷粉笔条件中增加 `this.lostSight === 0`，避免失去视线或目标隐身后盲扔粉笔。

#### P0-3：Tab 切换队友可绕过特殊任务的单局次数上限
- **位置**：`src/core/SpecialTasks.ts`（`left` / `bump`）
- **根因**：注释明确规定三个特殊任务为全局限次（传纸条 3 次、粉笔调包 1 次、偷吃午饭 1 次），但实现中将 `this.done` 的 key 写为 `s.id + '|' + id`（按学生 ID 隔离），玩家通过 `Tab` 轮切 4 名捣蛋学生可刷出 4 倍次数（最高 4,440 分），直接击穿 6,500 分目标标定。
- **修复**：将 `this.done` 键改为任务级全局 `id`，使特殊任务上限由全队共享，保持现有方法签名向后兼容。

---

### P1（显著视听、事件与物理判定缺陷）

#### P1-1：CCTV 小窗以 8 Hz 频闪切换双探头
- **位置**：`src/renderer/SceneRenderer.ts`（`renderCctv`）
- **根因**：`renderCctv` 在每次 8 Hz（125ms）渲染周期内直接执行 `this.cctvFeedIndex++ % feeds.length`，导致画面每秒在 1 号与 2 号探头之间硬切 8 次，产生强烈频闪。
- **修复**：将探头轮巡周期（`3500ms`）与 8 Hz 纹理刷新频率解耦，通过独立计时器 `cctvSwitchMs` 每 3.5 秒平滑切换探头，并同步更新 HUD 标注为「双探头 3.5s 轮巡 · 8 Hz」。

#### P1-2：粉笔盒哑火事件 `chalk_dud` 被同帧 `chalk_thrown` 覆盖且误计出手次数
- **位置**：`src/core/World.ts`、`src/core/GameEngine.ts`（`spawnChalk` / `playerThrow`）、`src/ai/TeacherAI.ts`（`throwChalk`）
- **根因**：`spawnChalk` 返回 `void`，哑火触发 `chalk_dud` 后，调用方仍无条件触发 `chalk_thrown`，导致同帧内 Toast 提示被覆盖、仍播放扔粉笔音效、且 `stats.chalkThrown` 被错误递增。
- **修复**：将 `spawnChalk` 返回值改为 `boolean`（哑火返回 `false`，正常出手返回 `true`），`playerThrow` 与 `TeacherAI.throwChalk` 仅在返回 `true` 时发出 `chalk_thrown`。

#### P1-3：Web Audio 多音调提示音同时叠响且缺少音量守卫与节点释放
- **位置**：`src/audio/AudioManager.ts`（`play`）
- **根因**：`arrest` / `escape` / `rollcall` 等多音调音效在 `for (const t of spec.tones)` 中全部以 `now` 启动，导致和弦式同时爆响而非旋律串行播放；同时 `volume <= 0` 会触发 `exponentialRampToValueAtTime` 非法参数异常，且临时 `PannerNode` 未在播放结束后断开。
- **修复**：引入 `cursor` 串行排程多音调，增加 `volume <= 0` 提前返回及 `Math.max(0.0001, ...)` 下限守卫，并在最后一个音频源 `onended` 回调中执行 `panner.disconnect()`。

#### P1-4：老师被麻醉针催眠期间仍能听见声音并切入调查态
- **位置**：`src/ai/TeacherAI.ts`（`hear`）
- **根因**：`hear()` 过滤了 `t.blindTimer > 0` 但遗漏了 `t.sleepTimer > 0`，导致被麻醉定身的老师在睡眠期间被声波切换到 `investigate` 并改写 `alertTargetPos`。
- **修复**：在 `hear()` 入口增加 `|| t.sleepTimer > 0` 守卫。

#### P1-5：闪光弹可穿墙致盲，且高速麻醉针存在跨帧隧穿风险
- **位置**：`src/core/GameEngine.ts`（`onProjectileHit` / `updateProjectiles`）
- **根因**：
  1. `flashbang` 仅判断水平距离 `d <= ITEM_EFFECT.flashRadius`，未做视线遮挡检测，隔着走廊/办公室实心墙也能致盲老师。
  2. `sleep_dart` 仅在移动前做单点圆柱判定，在较高速度或帧率波动下容易直接跨过老师判定半径。
- **修复**：
  1. `flashbang` 生效前调用 `isPointVisible(teacherEye, flashOrigin, ITEM_EFFECT.flashRadius, flashBlockers, [])` 校验直视可达性，**遮挡物只取墙与关着的门**（`tag === 'wall' || tag === 'door'`）。初版传 `this.colliders` 全量判定，审查实测会把教室内的课桌也算成遮挡（隔一张课桌即 `blindTimer=0`），已按 D52 收窄。
  2. `sleep_dart` 升级为本帧预测位移扫描线段判定，并先用 `raycast` 按墙体截断线段（既防高速隧穿，又防穿墙命中）。

---

### P2（渲染性能与代码整洁度）

#### P2-1：Zustand 全量订阅导致 `App` 15 Hz 整树重渲染及状态小缺陷
- **位置**：`src/App.tsx`、新增 `src/components/HudOverlay.tsx`
- **根因**：`App` 顶层调用无 selector 的 `useHud()`，导致画布外围根组件每秒随 HUD 刷新重渲染 15 次；重开对局时 `wasWriting` 闭包变量未随新引擎实例重置；`selectRole` 存在冗余且漏写 `difficulty` 的 `useHud.setState`；开局标题仍写 `v1.0`（与 `package.json` 的 `1.0.1` 不一致）。
- **修复**：
  1. 拆出 `src/components/HudOverlay.tsx`，将 5 块 HUD 区域拆分并用 `zustand/react/shallow` 的 `useShallow` 细粒度订阅；`App` 仅订阅 `targetScore` 与 `hasMatchStarted`（布尔阈值），彻底消除 15 Hz 整树重渲染。
  2. 在主循环中追踪 `lastEngine` 并在引擎实例切换时重置 `wasWriting = false`。
  3. 移除 `selectRole` 中冗余的 `useHud.setState`，统一交由 `[matchKey, role, difficulty]` 副作用初始化。
  4. 同步界面版本号为 `v1.0.1`。

#### P2-2：热路径临时数组分配优化
- **位置**：`src/core/Physics3D.ts`（`rayAabb`）、`src/renderer/SceneRenderer.ts`（`render`）
- **根因**：`rayAabb` 每次调用都分配长度为 3 的元组数组；`SceneRenderer.render` 每帧执行两次 `view.students.filter(...)` 分配新数组。
- **修复**：将 `rayAabb` 展开为 X/Y/Z 三轴直接判断（零堆分配）；在 `SceneRenderer` 中预分配 `solidStudents` / `ghostStudents` 复用缓冲区。

---

## 三、验证结果

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 类型检查 | `npm run typecheck` (`tsc --noEmit`) | 通过（0 错误） |
| 专项回归测试 | `npx vitest run tests/review_fixes.test.ts` | 9 / 9 通过（含审查后新增 2 项） |
| 全量测试与标定仿真 | `npm test` (`vitest run`) | **19 / 19 文件、163 / 163 用例全部通过**（含 32 种子 D51 门禁、`teachersim`、`calibrate-teacher`） |
| 生产构建 | `npm run build` (`tsc --noEmit && vite build`) | 通过（68 modules，543ms） |

---

## 四、本轮审查后的补充修正（2026-12-09）

独立复核发现初版三处问题，均已在本分支修正：

1. **P1-5 的闪光弹遮挡范围过宽**（已按 D52 收窄）。初版用 `this.colliders` 全量判定，实测教室内隔一张课桌即失效；同时它也是 PR 初版标定漂移的**唯一来源**——收窄后 matchsim 8 种子、teachersim 32 局、calibrate-teacher 全部回到 master 基线。
2. **P0-3 的文档表述不准确**。报告称「注释明确规定全局限次」，但 `left()` 的方法注释写的是「该学生这个任务还剩几次」，与 `maxPerMatch` 字段语义矛盾——文档本身自相矛盾，不是单向声明。已按用户拍板改为全队共享，并记为 D53。
3. **P0-1 的 AI 侧改动不可达**。`PranksterAI` 在 crawling 分支直接 `return intent`，`intent.interact` 恒为 `false`。保留改动仅为与玩家侧签名对称，不产生行为。

新增 2 项回归测试并做突变验证（去掉 tag 过滤 / `maxDist` 归零各红 1 项、退出码 1，恢复后 9/9 绿）。

**仍存在、本轮未修的瑕疵**：`flashbang` 的 `maxDist` 按 3D 距离比较，使有效水平半径从 6m 缩到约 5.85m；`sleep_dart` 扫描取水平最近点判断高度区间，存在漏判可能。详见 CHANGELOG「已知瑕疵」。
