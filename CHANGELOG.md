# CHANGELOG

## v0.7.0 — 美术重构 D：特效与后处理（2026-12-08）

### 新增
- `src/renderer/postfx.ts`：后处理链 RenderPass → UnrealBloom → 校色（暗角 + 暖色偏移）→ OutputPass。
  - 用 `samples: 4` 的 HalfFloat 渲染目标保住 MSAA —— 走 composer 之后主画面会失去抗锯齿。
  - 泛光阈值 1.5 / 强度 0.14 / 半径 0.3：阈值必须明显高于受光表面亮度，否则整屏蒙一层雾。
    第一版 1.15 / 0.28 / 0.5 把横幅和黑板冲淡了，实测截图后收敛到现在的值。
  - 校色放在 OutputPass **之前**（线性 HDR 上），暗角不会在 tone mapping 之后被压平。
- `src/renderer/effects.ts`：
  - 烟雾弹由**单个硬边半透明白球**改为每区 10 个软边烟团 Sprite（canvas 程序化软边贴图，
    缓慢绕中心漂移 + 上下起伏 + 自转，0.35s 淡入 / 最后 1.2s 淡出）。纯表现，遮挡判定仍在 core。
  - 抛射物由「全是小球」改为每种道具专属几何：粉笔=细圆柱、黑板擦=圆角盒、纸飞机=双翼 + 龙骨（双面）、
    烟雾弹/闪光弹=球、麻醉镖=细长圆柱；所有几何前进方向统一为 +Y，按速度方向对齐。
  - 闪光弹材质自发光 3.0，泛光会把它晕开。
- `textures.ts` 新增 `smokePuffTexture()`：软边径向渐变 + 偏心团块；所有团块外沿收在画布内，
  否则 Sprite 会出现方形硬边。

### 验证
- `npx tsc --noEmit` 干净；`npx vitest run` **15 文件 126 项全绿**；`npm run build` 通过（主 chunk 892 kB，仅体积提示）。
- 浏览器实测（内置 Browser，降级模式）：
  - 后处理：暗角可见、整体略暖、60 FPS、控制台**零报错**。
  - 烟雾：老师视角下 3 个烟雾区同时生效时，表现为两侧软边白雾，教室仍可辨认；
    旧的整屏白球已消失。烟团不透明度调到 0.55~0.9 以兑现「视线被挡住」。
  - 抛射物：闪光弹清晰可见并带泛光光晕；纸飞机因白色落在浅色墙面前对比度低，只能辨认出轮廓。
  - CCTV 画中画在走 composer 之后仍正常。
- 顺带查清了「左键粉笔扔不出去」的疑点：**不是缺陷**。事件序列（down→up 之间无 mousemove、
  `fallbackDragged=false`）与 `pendingChalk` 置位都正常；点击前后老师体力 57 → 39 正好扣 18、
  冷却 0 → 0.2（上限 0.6），投掷确实发生。此前读到冷却恒为 0 是采样时机问题。

### 已知问题
- 纸飞机白底对比度低，飞行中不够醒目。
- 学生仍缺脖子与领口、手臂是方管；老师只有朝向标记级的五官。
- 未做环境光遮蔽（AO）；低多边形场景加上 AO 会更立体，但要先测帧率代价。
- D31（开溜窗口 × 板书时长的数学死锁）仍未修。

### TODO
- 阶段 E 调色收尾（曝光 / 泛光终调、是否加 AO）。

## v0.6.0 — 美术重构 A/B/C：教室环境、课桌椅、角色（2026-12-08）

### 背景与方向
- 用户要求「场景/角色太粗糙，用审美重构，three.js 不够就用 blender」。已确认不装 Blender（ask_user 选项 3），
  全程纯 three.js 程序化：canvas 贴图 + 几何分层，**不引入任何外部图片或 GLB 资产**。
- 美术方向：明亮温暖的风格化低多边形 + 柔和阴影 + 暖色阳光，不追求照片级写实。
- 硬约束：**只改渲染层，不动任何玩法数据**（座位坐标、碰撞盒、寻路、身高常量、目标分、AI 全部不变），
  否则会作废 126 项测试与已标定的平衡。

### 阶段 A 环境（`7d1ef44`）
- 新增 `src/renderer/textures.ts`：全部贴图用 2D canvas 程序化生成（木地板、水磨石、黑板板书、横幅、挂图、
  黑板报、木纹、书封面），确定性 mulberry32 种子。
- 重写 `ClassroomBuilder`：墙裙 + 踢脚线、天花板与日光灯、窗框/玻璃/窗台、门套、黑板框 + 板槽 + 粉笔、
  挂钟、后墙黑板报、课程表/奖状/标语挂图、圆角木纹讲台、地面阳光光斑；装饰贴墙凸出 <=3cm，不进可行走区。
- `SceneRenderer`：HemisphereLight + 带 2048 阴影的太阳方向光 + 天花板补光 + 黑板灯；ACES 色调映射。

### 阶段 B 课桌椅与光影校准（`dce0abe`）
- `DeskInstancer` 重写：圆角木纹桌面、金属桌腿、横档、朝学生一侧的抽屉面板；书堆改为 3 本带封面贴图的书。
- 书堆总高用运行时守卫绑定 `book_pile` 碰撞盒高度，防止视觉与躲藏判定脱节。
- 光影校准结论：**阴影一直正常**，此前是环境光/补光过强把阴影冲淡；最终 hemi 1.0 + sun 2.5 + fill 8 + 黑板灯 12。
- 修正：three 0.187 已移除 `PCFSoftShadowMap`，改用 `PCFShadowMap`；改阴影相机范围后必须 `updateProjectionMatrix()`。

### 阶段 C 角色（本提交）
- 新增 `src/renderer/characters.ts`：学生拆成 7 个 InstancedMesh（躯干 / 头 / 头发 / 手臂 / 腿 / 鞋 / 眼睛），
  按姿态（crawling / seated / 其他）逐部件写矩阵与颜色。
- 外观变体**只由 `id` 的 FNV-1a 哈希决定，与 `role` 无关** —— 老师模式下捣蛋学生与 NPC 外观不可区分（身份保密）。
  学生模式才用蓝色校服 `0x4a86d8` 标识捣蛋队友。
- 老师重做：西装 + 衬衫领口 + 头 / 头发 / 眼镜 / 鼻子 + 双臂 + 腿鞋（鼻子与眼镜是背身/回头朝向标记，不能删）。
- 课桌补椅子（椅面 / 靠背 / 四条腿）：纯视觉件，座位 z 与 `maps.ts buildSeats` 一致，不做碰撞。
- 打磨：头发色调从近黑提亮（ACES + 半球光下纯黑会塌成没有体积的洞）；发壳向后仰 0.55rad 让发际线高于眼睛；
  发型三选一；眼睛圆心放在头部表面并放大（原先埋在发壳里看不见）；手臂收细 0.085 → 0.078。

### 调试记录：阶段 C 一度「崩溃」的真相
- 现象：浏览器黑屏、菜单按钮消失，`SceneRenderer.dispose` 抛 `Cannot read properties of undefined (reading 'dispose')`。
- 根因**不是代码缺陷**：5173 端口上的 Vite dev server 是别的会话遗留进程（PID 46376），它的模块缓存里存着
  阶段 C 中间态的 `SceneRenderer.ts`（构造函数是新的、`dispose` 还是旧的，仍在调 `this.bodies/heads/hands.dispose()`），
  文件监听器漏掉了最后一次写入，浏览器跑的是「新旧混合」版本。
- 定位方式：`curl` 拉取 dev server 实际供应的模块，与磁盘文件比对（不是靠猜代码）。
- 处理：`touch` 相关文件让缓存失效后恢复正常；未杀别人的进程。

### 验证
- `npx tsc --noEmit` 干净；`npx vitest run` **15 文件 126 项全绿**；`npm run build` 通过（主 chunk 861 kB，仅体积提示）。
- 浏览器实测（内置 Browser，降级模式，60 FPS）：
  - 学生模式：白色校服 + 肤色头 + 发型变化、椅子、书堆、蓝色校服队友可见。
  - 老师模式：全体学生统一白色校服（身份保密成立）、CCTV 画中画正常、眼睛与发型可见。
- **未验证**：按住类输入（W/E/R）、PointerLock 鼠标视角、坐标右键 —— Browser Use 下无法驱动。

### 已知问题
- 烟雾弹是单个半透明白球，硬边、糊满整屏 —— 阶段 D 重做。
- 学生缺脖子与领口，手臂是方管；老师只有朝向标记级的五官。
- D31（开溜窗口 × 板书时长的数学死锁）仍未修。

### TODO
- 阶段 D 特效与后处理（烟雾、抛射物、泛光 / 暗角等）。
- 阶段 E 调色收尾。

## v0.5.1 — Slice 3b 验收补强：DoD 扩样 + 断言补强 + 开溜窗口缺陷登记（2026-12-08）

### 计划变更
- 新增 D31：玩家老师「只写完一段 4s 板书」时开溜在数学上不可能（进度封顶 0.754），
  本轮不改玩法数值，登记为待裁决。

### 新增
- `tests/escape_window.test.ts`（2 项）：连续板书 7s 时 AI 罚站学生能开溜（链路守卫）；
  只写满一段 4s 板书时开溜进度封顶 <1（当前设计事实，改板书时长或读条会触发它变红）。
- DoD 样本 8 → 32 局（11~42 号种子），与标定组 1~8 保持错开。
- 补断言：DoD 胜负边界（学生胜场 8~24）；`calibrate-teacher` 完美替身学生胜场 >0。

### 实测
- 32 局 DoD：学生 21 胜 / 老师 11 胜，平均 198s，背身作案 636/1876（33.9%），
  `rescues=18`、`escapes=0`、`stuckTotal=0`、`cameraSmokes<=4` 全部成立。
- 学生模式零回归：在 Slice 2 原始提交 `81d96e0` 上跑 `matchsim`，
  与当前分支逐项一致（`switches=54 / rescues=38 / items=118 / smokes=42` 与三档标定区间）。
- 突变验证：`escapeRequiresBoardSec` 1→0 ⇒ `escape_window.test.ts` 红；恢复后复绿。
- 全量 15 文件 126 项全绿；`npm run build` 通过。

### 已知问题（未修，待裁决）
- D31 根因：`escapeRequiresBoardSec=1` + `BOARD_DUTY.writeSec=4` + `escapeHoldSec=4` 叠加，
  开溜窗口只剩 3s < 读条 4s。D28 的意图是「不再必然放走」，实际效果是「必然放不走」。
  修法（放宽 `writeSec` 或缩短 `escapeHoldSec`）会动老师模式 3000 分标定与学生模式零回归基线。

## v0.5.0 — Slice 3b（老师模式收尾：平衡 + HUD/CCTV + 双阵营验收）（2026-12-08）

### 计划变更
- 新增 D22~D30：老师模式独立目标分 **3000**、CCTV 真实盲区与 FOV 语义、监控烟雾节制、
  双替身标定、RT 画中画、身份保密、板书朝向与 1s 开溜门槛、全边沿输入暂存、逃跑躲藏与卡死计时。
- 新增 `DESIGN_PLAN.md` §14 Slice 3 实测结论。
- 更正 Slice 2 汇总记录：原始 HEAD 与最终代码均为 **switches=54 / rescues=38 / items=118 / smokes=42**；
  旧摘要 25/16/47/16 为记录误差，不是本轮回归。

### 新增
- 老师模式无头仿真：`makeTeacherPolicy` / `makeHumanTeacherPolicy` / `runTeacherMatch`，
  含作案发起与背身成功率、监控烟雾、卡死现场、板书与误抓统计。
- `CctvSystem.enabled` / `wouldFlag`：学生模式完全关闭；老师 AI 与 AI 学生共用 `suspicionRate` 几何判定。
- 老师 HUD：体力、板书期限与读条、总进度、粉笔 / 黑板擦冷却、误抓红字、闪光白屏、
  CCTV 可疑座位列表（**只显示座位号，不显示捣蛋学生姓名**）。
- CCTV 画中画：256×144 `WebGLRenderTarget`，8Hz 双探头轮巡，每主帧通过 viewport/scissor blit；
  水平 70° 感知视锥与 Three.js 垂直 FOV 严格换算。
- 阵营入口与操作说明；`App.tsx` 使用 `engine.cameraEye()`，老师开局 yaw 为 π。
- 新测试：`teachersim.test.ts`、`calibrate-teacher.test.ts`、`cctv.test.ts`、`input.test.ts`；
  `teacher_mode.test.ts` 与 `engine.test.ts` 增加老师公平性和高刷屏回归。
- `gui-test-screenshots/` 保留最终双阵营浏览器证据。

### 平衡与 DoD
- 最终 3000 分标定（1~8 号种子）：完美老师 5 胜 / 学生 3 胜、平均 118s；
  人类化老师 3 胜 / 学生 5 胜、平均 208s。
- 独立 DoD（11~18 号种子）：每局作案发起 >0；背身作案合计 171/487 完成（35.1%）；
  学生 7 胜 / 老师 1 胜，146~240s，所有局零卡死。
- 监控布局：24/36 席端坐可见、11/36 席匍匐可见；座位 25 等为真实盲区，不再全覆盖 4 个捣蛋座位。
- 每名学生最多一颗烟雾用于监控，最后一颗保留逃生；独立 DoD 每队监控烟 2~3 颗。

### 修掉的缺陷
- 玩家老师 `aiState` 死值导致 AI 学生不能识别板书窗口；玩家连续板书现同样需满 1s 才开放开溜。
- 老师模式下 AI 救援 / 退场错误触发灵魂切人、重置相机并写入 `activeControlledStudentId`。
- 捣蛋学生蓝色、NPC 灰色和作案座位 toast 绕过身份猜测；统一外观并清理老师侧信息泄露。
- 144Hz 0-tick 帧吞掉粉笔 / 黑板擦 / 逮捕；一帧多 tick 重复逮捕会随后误抓 NPC。
- 降级模式左键拖动顺便投掷；现累计位移，只有未拖动单击在 mouseup 投掷。
- 玩家老师正视全班按 R 也算板书、误抓僵直产生幽灵板书窗口。
- AI 逃跑躲进 CCTV 持续覆盖桌底导致怀疑度无法下降；卡死计时跨目标误报。
- 闪光弹只有文字没有白屏；CCTV 画面 FOV 与感知不一致；8Hz 小窗若直接画主画布会被清屏。

### 测试与构建
- 最终全量 **124 项测试全绿（14 个文件）**；`npm run build`（`tsc --noEmit && vite build`）通过。
- 突变验证：撤掉粉笔暂存 ⇒ 高刷屏测试红（100 vs 82）；撤掉切人守卫 ⇒ 老师自动接管测试红
  （`stu_p1` vs `null`）；恢复后 30 项定向测试重新全绿。
- Vite 仍提示主 chunk 超过 500kB，属于体积提示，不影响构建成功。

### 浏览器实测与边界
- Browser Use / 1280×720 / 双阵营实时 **60 FPS**；老师 CCTV、粉笔、板书超时、AI 得分与可疑座位，
  学生纸飞机 ×3→×2 均有最终截图。
- 未启动 Computer Use；无后台桌面 / Computer Use 进程，不影响 UU 会话。
- 本运行时不支持坐标右键，按住类输入与 PointerLock 视角未完整验证；相关规则由确定性单测覆盖。
- 仿真替身不代表真人胜率，3000 分仍需后续真人手感复核。

## v0.5.0 — Slice 2（人群 + 灵魂切人 + 道具）（2026-12-08）

### 计划变更
- 新增 D17（4 人局目标分 6500，方案 D3 的 3900 废弃）、D18（拍肩解救读条 1s / 距离 1.3m）、
  D19（AI 队友的反应延迟 / 失手 / 作案后装乖 / 角色承诺）、D20（罚站位占用表）、D21（道具不误伤学生）。
- 新增 §13 Slice 2 实测结论。
- 方案 §7 写的「v0.5 四件道具」本轮只交付 3 件：第 4 件是老师阵营的**教室监控探头**，随 Slice 3 做。

### 新增
- `src/types/game.ts`：`NpcPose`、`ItemId`、`headLowered`、`inventory`、`npcPose`、`TeacherEntity.targetId`、
  `MatchState.wipeAllTimer`；`EngineEvent` 各事件补 `studentId`，新增 `rescue` / `switch_student` / `switch_denied` /
  `item_used` / `item_empty` / `smoke` / `teacher_blind`。
- `src/data/items.ts`：三件学生道具 + 抛射物参数（含 `hitsStudents` / `areaDamage`）。
- `src/data/tasks.ts`：第二任务「桌底偷玩手机」（6s / +160 / 匍匐姿态 / 低头）。
- `src/data/teachers.ts`：`RESCUE`、`MISJUDGE`、`BOARD_DUTY`、`CCTV`、`PRANKSTER_AI`（含反应延迟 / 失手 / 装乖 / 角色承诺）。
- `src/core/World.ts`：多学生接口（`students` / `pranksters` / `activeStudent` / `smokes` / `seats` / `match`）。
- `src/core/ItemSystem.ts`、`src/ai/NpcAI.ts`、`src/ai/PranksterAI.ts`（新）。
- `src/core/GameEngine.ts` 重写为多学生版：Tab 切人、救回后控制权自动切回、全军覆没、道具落地效果、
  罚站位分配、玩家退场后自动接管、座位占用（NPC 的座位坐不了）。
- `src/core/headless.ts` 重写：团队策略 + `rescuerPolicy`（Tab + 拍肩）+ `sloppyPolicy`（不谨慎玩家）+
  `SOLO_CONFIG` / `TEAM_CONFIG` + 姿态 / AI 模式时间分布探针 + 卡死现场日志。
- 渲染：28 名学生用 InstancedMesh（身体 / 头 / 手共 3 次 draw call）、按类型着色的抛射物、半透明烟团。
- HUD 换正式实现：Tailwind 4 + Zustand 5（`src/store/hud.ts`），新增队友列表、道具槽、罚站 / 开溜 / 救援读条。
- 输入：`Tab` 切人（400ms 防抖）+ `1` / `2` / `3` 道具键。
- 新增 `tests/slice2.test.ts`（14 项）。

### 测试
- 全量 **87 项**无头测试绿（9 个文件），`npm run build`（`tsc --noEmit && vite build`）通过。
- 突变验证：救回后切回、闪光弹致盲、桌底爬出三处改回缺陷版，对应测试全部变红。

### 修掉的缺陷（均由实测发现）
- **AI 队友逃进桌底后永远出不来**：`seat` 模式匍匐时只请求「起身」，而桌底 `canStandUp` 必然失败。
  seed 3 三个队友匍匐 230s，团队 240s 只打 4000 分。修法：先爬到座位后方过道再起身。
  （靠「姿态 / 模式时间分布」探针定位；最初的卡死判据漏掉了 `seat` 模式。）
- **AI 队友在座位与罚站区之间反复横跳**：玩家走近时「谁更近」每 tick 翻转。修法：角色承诺。
- **3 名 AI 队友太强，玩家躺平也能赢**（队友自己就能打 7520~9920）。修法：作案后装乖 5s。
- **AI 队友零破绽 ⇒ 抓捕链路在仿真里走不到**（240s 抓捕 0 次）。修法：反应延迟 + 失手模型。
- **`PranksterAI` 绕过 `ItemSystem` 构造函数**：改为正式持有实例。
- **端坐且手没抬起时白跑射线**：只跳射线、判定照常走。

### 实测结论
- 目标分标定（8 种子 × 240s 上限，4 人局）：躺平 4800~5640 / 谨慎 6240~7880 / 不谨慎 9360~10680 / 莽夫 880~1760 ⇒ 定 **6500**。
- 卡死回归门：4 策略 × 8 种子共 32 局，`stuckTotal` 全为 0。
- 救人链路：8 局合计 **54 次 Tab 切人、38 次拍肩解救**；道具链路合计 **items=118、smokes=42**。
  2026-12-08 在原始 `81d96e0` 所在干净 HEAD 与 Slice 3 最终代码上分别复跑，逐项数字完全一致；
  旧摘要的 25/16/47/16 是记录误差，不是 Slice 3 回归。
- 浏览器实测（后台桌面前台 Chrome，独立 profile）：渲染正常；`Tab` 切人、`1` / `2` 道具键生效；
  顺带观察到 AI 托管的角色罚站后开溜成功（−80 分）。

### 已知未验证 / 后续 TODO
- **老师对「只在背身时作案」的策略几乎没有牙齿**：不谨慎玩家 8 局合计只有 4 次抓捕。
  根因是回马枪单次最多把怀疑度推到约 72 且按 12/s 衰减，攒不到 100。本轮**没有改方案常量**
  （改了会推翻已提交的 Slice 1 标定），留到 v0.5 真人试玩后与 `feintProb` / `SUSPICION` 一起调。
- 拍肩解救、罚站 UI、全军覆没、结算页在真实浏览器里的表现：只有单测 + 无头仿真证据，没有截图。
- 按住类输入与 PointerLock 鼠标转视角：驱动能力限制，与 Slice 1 相同。
- 仿真里的玩家策略对老师朝向的判断是完美的，上表是上限参考，不是真人胜率。
- Slice 3：老师模式（玩家老师 + 板书硬约束 + CCTV + 误抓 NPC）。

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
