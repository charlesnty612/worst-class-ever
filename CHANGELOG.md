# CHANGELOG

## 未发布 — 三款皮肤按用户参考图重做（2026-12-11）

### 背景
- 用户反馈「这三太丑了，一点都不像」，并提供奶娃 / 大肥鱼 / 豆包三张参考图，要求按图重新建模。
- 问卷裁决两项：① 三款皮肤穿自己的衣服、不再被蓝校服覆盖，只给三款皮肤加蓝袖章；② 学生与老师一起重做。

### 变更
- 新增 `src/renderer/speciesColors.ts`（三款配色，无 import，避免 studentLooks ↔ speciesGeometry 循环依赖）与 `src/renderer/speciesGeometry.ts`（全部皮肤几何，学生与老师共用）。
- **奶娃**：梨形身改用 LatheGeometry 母线（顶部平口、底部下探 0.38 盖住大腿根 ⇒ 露出来的腿只剩一小截）；头下沉 5cm 咬进顶口（`headSink`，躯干顶同步抬高，头顶高度不变）；粗腿（`legThick` 1.25）、短臂前弯（`armScale` 0.62 / `armBend` 0.5）、大一点的脚掌。
- **豆包**：波波头去掉两坨椭球刘海（之前被读成「两个发髻」），改成两片侧倾 45° 的发壳交出「∧」形中分发际线 + 齐下巴两侧直发 + 后脑 + 脸侧碎发；围巾加厚（环 0.115×0.06）、垂片加宽加长（0.14×0.36）；眼影更粉。
- **大肥鱼**：红唇里嵌深色口腔（张嘴笑）；鼻头缩小；蓝袖章与大肥鱼袖口分用两种环（袖口带荷叶边、袖章是干净的箍）。
- `src/renderer/studentGeometry.ts`：删掉旧物种几何，只留经典件；`cap` / `tuft` 改为导出。
- `src/renderer/studentLooks.ts`：`SpeciesLook` 重写，新增 `legThick` / `headSink` / `armBend`；`TEAM_APRON_COLOR` → `TEAM_ARMBAND_COLOR = PRANKSTER_TOP`。
- `src/renderer/characters.ts`：皮肤件路由（speciesHead + 专用脸/发/躯干/裙/尾/脚/围巾/袖章/袖口），皮肤款头不走 `parts.head`（经典头用独立下标，避免实例空洞）；袖章套在上臂 28%~66%、比手臂粗 22%；趴姿躯干中心抬到半厚。
- `src/renderer/teacherFigure.ts`：三款老师改用同一套皮肤几何（`toTeacherHead`），经典西装块收进 `if (!skinId)`；奶娃老师梨身 1.05m、头下沉、短臂、粗腿。

### 验证
- `npx tsc --noEmit` 干净；全量回归 **291/291**（28 个测试文件；上轮 290/290，本轮 +1 用例「头顶高度钉玩法常量」）。
- 新用例突变验证：去掉站立分支的 `+ headSink` 补偿 → 用例红（头心低 0.05m），恢复后绿。
- 真浏览器截图（系统 Chrome + swiftshader；临时 `_charviewer.html` 八视角 + 坐/趴姿面板，用完即删）：三款学生与老师逐张与参考图特征比对，四轮修正后全部对上 —— 奶娃「梨形身 + 短腿 + 短臂 + 三趾脚」、豆包「中分波波头 + 厚围巾」、大肥鱼「张嘴笑 + 女仆围裙 + 鲸尾」。
- `npx vite build` 通过（`dist/assets/index-BVVsN0hJ.js`，992252 字节）。

### 已知偏差 / 未做
- **与设计文档 5.4 的关系**：用户明确要求按其提供的参考图建模（含大肥鱼的女仆装），本轮照做；文档 5.4 里「不逐点复制社区女仆装」的旧约束已被用户指令覆盖，参考图来源与商标边界仍需用户自行确认。
- **奶娃眼睛数量**：参考图是侧面只见一只眼，正面按两只对称建模（常量 `BABY_EYE_COUNT`，改成 1 即独眼）。
- 截图验证用的是 swiftshader 软件渲染，真实手机 GPU / 手感未测。

### 部署（2026-12-11）
- 推送：`master` `9eb70e5..239a263`，推送后 `origin/master` = `239a263`，工作区干净。
- 原地更新同一站点 `node_id=472093057282578`（https://igglh051yfk8s.space.mcode.cn）：首页由 `assets/index-Darw_KaQ.js` 换成 `assets/index-BVVsN0hJ.js`（992,252 字节，HTTP 200，与本地 `dist` 字节数一致）+ `assets/index-GZ1YSRD1.css`（25,223 字节，HTTP 200）；旧资源 404。
- 原地更新的完整步骤已留在仓库根目录 `部署与原地更新.md`（本次部署后补写并单独提交；文档不进构建产物，故未再次部署，云端源码副本比仓库落后这一个文档提交）。

## 未发布 — AI 队友「陈旧路径」缺陷修复 + 奶娃老师代价项裁决（2026-12-11）

### 修复
- **AI 捣蛋队友在老师模式下原地停滞 2s**（`src/ai/PranksterAI.ts` 的 `moveTo`）：老师模式的 `needsPath` 故意不含「路径走完」（精确终点已接在路径末尾，走完即到位，避免每 tick 重算同一条路径造成原地抖动），但引擎会瞬移学生（罚站释放回座位 standPoint、起身到 standPoint、押送跟随老师），路径走完时人已不在终点 → 既不重算也不移动，原地停滞到 2s 卡死检测清空路径才自愈。
  - 证据：human 替身 120 局，classic 2 次（种子 43、113）/ fish 8 次（种子 17、34、36、41、54、65、99、114），两组种子完全不重叠；10 次同一签名 `stu_p0 rescue pathIdx=5/5 next=— goal=2.88,2.05 path=2.94,6.56 > 3.56,6.31 > 3.56,2.44 > 2.94,2.06 > 2.88,2.05`。卡住时人距目标 4.52m、距被罚站队友 4.45m（拍肩需 1.3m），目标点与自身均判定可走 → 「走完路径即视为到位」这类最小修法不够。
  - 修法：老师模式在「路径已走完 **且** 离目标 ≥ 0.25m（`ARRIVE_EPS`）」时重算；已到位仍不重算；学生模式行为不变（仍是走完即逐 tick 重算，不扰动既有标定随机流）。
- 新增 `tests/stuckPathRecovery.test.ts`（2 用例）：真实 `GameEngine`（老师模式）+ 引擎自己的 `PranksterAI`，复现现场签名（路径 5 节点、终点 2.88,2.05，走完后把人瞬移回座位站位）后断言 10 tick 内位移 > 0.1m 且 3s 内 `stuckCount === 0`；另一用例断言已到位时 `findPath` 零调用。突变验证：改回缺陷版 → 用例 1 红（位移 0）；把老师模式例外整个删掉（走完就重算）→ 用例 2 红（60 tick 内 54 次重算）。

### 裁决
- **奶娃老师代价项：不补**（理由与数据写进设计文档 2.8 T1 行尾）：文档本就记录了粉笔冷却代价被移除的理由（原 0.9s 与第一轮 0.75s 在旧固定种子口径的 human 替身下均测得 0/8）；120 局配对下奶娃老师与 classic 不可区分（老师胜场 20/120 vs 23/120、学生均分差 +45、t=0.98），当前「小增益、无代价」的实际效果是打平；补代价会造出真实弱势，与「皮肤不该更弱」的方向冲突。
- **fish 8 次 vs classic 2 次不是皮肤强弱问题**：同一缺陷在不同老师移速下的暴露次数差异；根因已修，修复后两组均为 0。

### 验证
- 修复后重跑同一 120 局 human 替身探针：**classic 2→0、fish 8→0**（275s），10 次卡住全部消失。
- `npx tsc --noEmit` 干净；全量回归 **290/290**（28 个测试文件；上轮 288/288、27 文件，本轮 +1 文件 +2 用例）。
- **标定零漂移**（与 D54 / D55 / D56 基线逐项一致）：matchsim 躺平 5640,5640,5920,5800,6280,4920,3440,5320 / 谨慎 6240,7760,7480,7840,7480,7880,7080,6560 / 不谨慎 9840,9360,10680,9640,9400,9520,10080,9840；slice2 switches=52 rescues=36、items=118 smokes=42；teachersim 32 局 22:10、backDone 637/1872、itemUses smoke 156 / plane 76 / flash 25；calibrate-teacher perfect 学生胜 3/8（118s）、human 学生胜 5/8（208s）；批 3 带皮肤八种子与设计文档记录逐项相同（学生 classic 7/8 6515、baby 7/8 6515、doubao 5/8 6435、fish 8/8 6545；老师 perfect 5/5/4/5、human 3/2/3/1，各组 stuck 0）。

### 平衡复测（修复后，同口径 human 替身 120 局配对）
- 四款配对探针（560.6s）：**classic 23/120 / 学生均分 2806**（与修复前逐字相同）；**baby 20/120 / 2851**（逐字相同，配对 12 胜 15 负、均分差 +45、t=0.98）；**fish 16/120 / 2856**（修复前 21/120 / 2832）。
- fish vs classic 配对：**10 胜 17 负、均分差 +50、t=0.85、McNemar p=0.248 → 仍不可区分**。
- 豆包臂按同口径（human 替身 + `doubaoRollCallPolicy` 点名替身）单独重测（299.7s）：**22/120 / 2804、点名 219 次**，配对 7 胜 8 负、均分差 −2、t=−0.04、McNemar p=1.000（修复前 22/120 / 2802、点名 219 次、7 胜 8 负、−4、t=−0.09）。
- 结论：**修复不改变「三款老师皮肤与 classic 不可区分」的结论**，本轮仍不调数值。fish 的位移只出现在卡住最多的那一臂，方向与「学生不再白丢 2s」一致。
### 已知偏差 / 未修
- **修复改变了 AI 学生的行为**：同一批 120 局 human 替身里 fish 老师胜场 **21 → 16**（classic 仍 23），学生均分 2832 → 2856。差值来自「学生不再白丢 2s 停滞」，不是皮肤数值变化；按同口径配对复测后 fish vs classic 仍不可区分（见上「平衡复测」）。
- **相邻缺陷未修**：路径未走完时人被引擎瞬移，AI 会从新位置直线走向旧路点（路径跟随不校验可走性），可能斜穿课桌。240 局探针里 10 次卡住全是「路径已走完」签名，未观察到这一种；修它会改动更多对局行为，本次只记录。
- 探针已删（`tests/_tmp_stuck_probe.test.ts` / `_tmp_stuck_geo.test.ts` / `_tmp_stuck_dbg.test.ts` / `_tmp_postfix_balance.test.ts` / `_tmp_postfix_doubao.test.ts`），缺陷本身可由 `tests/stuckPathRecovery.test.ts` 复现；120 局计数需重写探针才能复跑。

### 部署（2026-12-11）
- 推送：`master` `d0bb09d..ec2f87d`（`ac705d8` 单 renderer + 文档回填、`f43beb8` stuck 修复、`ec2f87d` 平衡复测留痕）；推送后 `origin/master` = `ec2f87d`，工作区干净。
- 原地更新同一站点 `node_id=472093057282578`（https://igglh051yfk8s.space.mcode.cn）：首页由 D57 的 `assets/index-C0bCY636.js` 换成 `assets/index-Darw_KaQ.js`（982,505 字节，HTTP 200，与本地 `dist` 逐字节一致）+ `assets/index-Bpd6Y5VA.css`（24,975 字节）；旧 D57 资源 404。
- `source_path` 直接用仓库根：另一会话工作树删除后归档体积约 6 MB（不含 `node_modules`），不再需要 `git archive` 暂存副本这一步。

## 未发布 — 菜单预览改单 renderer + 设计文档按实现回填 + 删除另一会话工作树（D57 修补，2026-12-11）

### 变更
- **菜单预览六张共用一个 renderer**（`src/renderer/skinPreview.ts`）：原先 `shotStudent` / `shotTeacher` 各自 `makeRenderer()`，主菜单首屏同步创建 6 个 WebGL 上下文；改为 `getSkinPreviews()` 建一个 renderer + 一块 canvas，顺序拍完 6 张后统一 `dispose()` + `forceContextLoss()`。单张渲染失败仍只让该张回 `null`（文字卡）；新增两道降级守卫：开不出上下文 → 六张全 `null`；上下文中途丢失 → 剩余款不再硬拍空白图，直接 `null`。缓存仍只留 dataURL。
- **新增 `tests/skinPreview.test.ts`（5 用例）**：只把 three 的 `WebGLRenderer` 换成计数替身（场景 / 几何 / 材质 / 实例化部件 / 老师 figure 全部真实实现），断言「建 1 个 renderer / 1 块 canvas / render 6 次 / 统一释放」「缓存命中不重拍」「单张失败隔离」「开不出上下文全降级」「上下文中途丢失不再硬拍」。
- **设计文档《角色选择与抽象建模设计.md》按实现回填 12 处**：2.3 三款的队服件与围巾颜色（围巾恒用 `look.neckColor`、豆包为红 `0xc0392b`，不染队友蓝；队服垂片批 3 起为白边 `0xf2f2ee`）；2.7 / 4.6 / 4.7 大肥鱼声波口径补上纸条传出 45→54（实现三处声波都 +9，文档原只写两处）；5.1 队服信号不再写「染 PRANKSTER_TOP 蓝」；批 3 落地口径补记单 renderer；批 3 最终验收与 H1 的日志引用改为「可由 `tests/batch3_calibrate.test.ts` 复跑重现」（原日志已随工作树删除）；基线工作树路径标注已删。
- **删除另一会话工作树** `.worktrees/feat-auto-20261211-7e8cd2f0`（679 MB，40 项未跟踪的探针 / 日志 / 截图）：先关掉它遗留的 `vite preview`（pid 55960 / 56316，占着 4173 端口与目录句柄），再走可恢复删除通道（`rm -r --`）+ `git worktree prune`。分支 `feat/auto-20261211-7e8cd2f0` 保留在 `c626ce2`（无独有提交，内容全部已在 master）。该工作树的验收数字已由入库的 `tests/batch3_calibrate.test.ts` 复跑逐项重现，证据链未丢。

### 平衡复核（本轮不改任何数值）
- 上一轮留痕里写的「人类化替身下老师皮肤明显更弱」**是过度解读**，本轮用放大样本实测推翻：按 `tests/batch3_calibrate.test.ts` 的 `runTeacherCalib` 口径（8 种子子集逐字复现文档数字：classic 3/8、baby 2/8、doubao 3/8、fish 1/8）放大到 **human 120 局 / perfect 60 局配对**：
  - human（老师胜场 / 学生均分）：classic 23/120 / 2806、baby 20/120 / 2851、doubao 22/120 / 2802（点名 219 次）、fish 21/120 / 2832。
  - human 配对 vs classic：baby 12 胜 15 负、均分差 +45（t=0.98）；doubao 7 胜 8 负、均分差 −4（t=−0.09）；fish 12 胜 14 负、均分差 +26（t=0.43）。McNemar p≈0.85。
  - perfect（60 局）：classic 43、baby 42、doubao 42、fish 43；配对 t 全部 |t|≤0.80。
  - 结论：三款老师皮肤与 classic 在两种替身下都**不可区分**，8 种子的 3/8→2/8、1/8 是抽样噪声。故不改数值（照噪声调数值比不调更糟）。

### 验证
- `npx tsc --noEmit` 干净；全量回归 **288/288**（27 个测试文件；上轮 283/283、26 文件，本轮 +1 文件 +5 用例）。
- 标定零漂移（与 D54 / D55 / D56 基线逐项一致）：matchsim 躺平 5640,5640,5920,5800,6280,4920,3440,5320 / 谨慎 6240,7760,7480,7840,7480,7880,7080,6560 / 不谨慎 9840,9360,10680,9640,9400,9520,10080,9840；teachersim 32 局 22:10、backDone 637/1872、itemUses smoke 156 / plane 76 / flash 25；calibrate-teacher perfect 3/8（118s）、human 5/8（208s）；批 3 带皮肤标定与文档记录逐项相同。
- 突变验证：把预览改回「每张各开一个 renderer」的缺陷版 → 新用例 **4/5 变红**（`created` 6≠1、`renderCalls` 6≠2），恢复后 5/5 绿。
- 真浏览器（系统 Chrome + swiftshader，`getContext` 计数探针）：主菜单预览 WebGL 上下文 **6 → 1**（240×300；另两个是主场景 1280×1000 与 CCTV 300×150），切阵营后不新建；六张预览图都正常（240×300，dataURL 34~46 KB），控制台零报错。

### 验证边界与已知偏差
- **120 局配对只能排除 ≥5% 量级的差异**：fish 均分差 95% CI ≈ [−93, +145]（3000 目标的 5% 以内），更小的差异测不出来。
- **8 种子口径仍会复现那组数字**（同一探针的 first8 子集逐字相同），读到 3/8→2/8、1/8 时不要当结论。
- **探针里的新信号，未下结论**：human 120 局中 AI 捣蛋学生 `stuck` 计数 classic / baby / doubao 各 2、fish 8（条件检验 p≈0.11）。`stuck` 是「同一目标下连续 2s 位移 <0.05m」，命中后清空路径重新规划（自愈），不是死锁；入库测试断言的 `stuck=0` 只在 8 种子口径成立。（2026-12-11 已排查确认为真实缺陷并修复，见本文顶部新段。）
- **奶娃老师没有代价项**：`BABY_TEACHER_SKILL` 冲速 4.35 > 经典 4.2、冲刺耗体 10.5/s < 经典 12/s、粉笔冷却 0.6s = 经典 `CHALK.cooldownSec` 0.6s。与文档「代价统一落在所有者自身的一项变差上，避免纯增益」冲突（两轮调参把粉笔冷却 0.9→0.75→0.6 调到了与经典持平）。2026-12-11 裁决：不补（理由与数据见本文顶部新段与设计文档 2.8 T1 行尾）。
- **菜单首屏阻塞仍未实测**：本轮只把上下文数量从 6 降到 1，没有在低配机 / 移动端实测首屏耗时。

### 部署（本轮未单独发布，已随顶部新段一并上线）
- 本轮改动未单独部署；已随本文顶部「陈旧路径」修复段一并原地更新上线（2026-12-11，线上现为 `assets/index-Darw_KaQ.js`）。

## 未发布 — 双阵营三款选角 + 特有能力 + 抽象物种建模 + 随机昵称（D57，2026-12-11）

### 变更（提交 `c626ce2`，另一会话实施；本轮只补留痕与修缺陷）
- **选角**：学生侧奶娃 / 豆包拟人 / 大肥鱼，老师侧奶娃老师 / 豆包老师 / 大肥鱼老师；每款 = 全部通用能力 + 恰好 1 个特有能力，经典款只留给 NPC / AI；默认皮肤奶娃（`DEFAULT_SKIN_ID='baby'`）；改角 = 重开局；按阵营分别本地持久化（`worst-class-ever:skin:student:v1` / `:teacher:v1`），非法值经 `isSkinId` / `resolveSkinId` 回落。
- **特有能力数值**（`src/data/characters.ts`）：学生奶娃 匍速 1.65 / 站速 2.55 / 手机速率 1.2 / 匍匐怀疑 ×0.75；豆包 哄人（最近罚站队友拘留 +5s、冷却 50s、自身位置发 decoy 70/6m）；大肥鱼 任务速率 ×1.25 + 声波 +9。老师奶娃 冲速 4.35 / 冲刺耗体 10.5/s / 粉笔冷却 0.6s；豆包 点名 3 人 / 冷却 25s / 额外 −15 体力；大肥鱼 板书回体 34/s / 完成段 3.2s / 步行 2.2 / 冲刺 3.95。
- **门控**：`isSkinBearer(s)` = 学生模式 + `s.isPlayer` + `s.id==='stu_p0'`，AI 队友与 NPC 恒 classic。感知侧只给 `Visibility.suspicionRate` 加一个 `crawlingMult` 数值参数（`TeacherAI` / `CctvSystem` 传 `world.crawlingSuspicionMultFor(s)`），不新增身份字段。
- **渲染**：学生物种走专用网格（`babyFace` / `babyHair` / `doubaoBob` / `fishHair` / `fishTail` / `belly` / `apron`），门控 `!disguisePranksters && !s.isActive && s.id==='stu_p0' && s.species!=='classic'`；`teacherFigure(skin)` 只换头附件 / 领口 / 肤发色 / 躯干膨胀，三款的鼻头与圆眼镜齐备；菜单预览 `skinPreview.ts` 每款一张 240×300 离屏快照。
- **昵称**：`src/data/studentNames.ts` 24 人抽象池，开局按独立种子流 `mulberry32(nameSeed ^ 0x243f6a88)` 不放回抽名写入实体 `name`（不消耗主 rng）；老师模式 `studentDisplayLabel` 只给座位号。

### 修复（本轮）
- **纸条声波跨实体串味**（`src/core/SpecialTasks.ts` + `src/core/GameEngine.ts`）：`notePress` 读的实例字段 `noteRates` 由同 tick 里**后执行**的 `tick()` 写入，读到的其实是「上一个被 tick 的实体」的速率。实测双向坐实：① 大肥鱼写完纸条 → Tab 切到队友推一 tick → 切回按 G，传出声波 **45**（应为 54，丢 +9）；② 队友写完纸条 → 切到承载者推一 tick → 切回队友按 G，非承载者 **54**（应为 45，白拿 +9）。修法：删除实例字段，`notePress(s, rates)` 与 `tick(..., rates)` 都由引擎按当前实体传 `noteSkinRates(s)`（`updatePlayerStudent` 里算一次，两处共用）。
- 新增回归用例 `tests/batch1_skins.test.ts`「纸条声波不串味：Tab 切人再切回，承载者仍 54；非承载者恒 45」：在缺陷版上实测变红（45≠54），反向用临时探针单独实测变红（54≠45，探针跑完即删）；修复后转绿。

### 验证
- `npx tsc --noEmit` 干净；全量回归 **283/283**（26 个测试文件；D57 提交时为 282/282，本轮 +1）。
- 标定零漂移（与 D54 / D55 / D56 基线逐项一致）：matchsim 躺平 5640,5640,5920,5800,6280,4920,3440,5320 / 谨慎 6240,7760,7480,7840,7480,7880,7080,6560 / 不谨慎 9840,9360,10680,9640,9400,9520,10080,9840；teachersim 32 局 22:10、backDone 637/1872、itemUses smoke 156 / plane 76 / flash 25；calibrate-teacher perfect 3/8（118s）、human 5/8（208s）；slice2 switches=52 rescues=36、items=118 smokes=42。

### 验证边界与已知偏差
- **默认对局不再是标定过的 classic**：默认皮肤 = 奶娃，三套标定仍以 classic 为基线。批 3 标定里带皮肤的对局单列：学生侧 greedy 替身 classic 7/8、baby 7/8、doubao 5/8、fish 8/8；老师侧 perfect 替身 classic 5/8、baby 5/8、doubao 4/8、fish 5/8，human 替身 classic 3/8、baby 2/8、doubao 3/8、fish 1/8（胜场为老师胜）。
- 菜单首屏 `App.tsx:78` 同步生成 6 张离屏快照（3 学生 + 3 老师，各建一个 WebGLRenderer 后 dispose）；低配机 / 移动端首屏阻塞**未实测**。
- 设计文档与实现有两处不一致，本轮只记录、未改文档：① 2.3 写豆包围巾「学生模式染队友蓝」，实现始终用 `look.neckColor`（`characters.ts:628,634,697`），`tests/batch3_skins.test.ts:174` 断言红围巾仍在；② 4.7 数值表未列纸条传出 +9（实现为 54）。
- D57 的验收证据（`_batch3_calibrate_round2_unified.log` 等探针日志与截图）仍在 worktree `.worktrees/feat-auto-20261211-7e8cd2f0` 的未跟踪文件里，未入库；删除该 worktree 前需先决定是否留档。

### 部署（2026-12-11）
- 原地更新同一站点 `node_id=472093057282578`（https://igglh051yfk8s.space.mcode.cn）：首页由 D56 的 `assets/index-CZicSFy3.js` 换成 D57 的 `assets/index-C0bCY636.js`（982,366 字节，HTTP 200，与本地构建逐字节一致）+ `assets/index-Bpd6Y5VA.css`（24,975 字节）；旧 D56 资源 404；线上包内已含双阵营皮肤持久化键与三款皮肤名。
- 首次部署被 `validate_source` 拒绝：源码目录 550,123,541 字节 > 209,715,200 上限，元凶是仓库内的 `.worktrees/feat-auto-20261211-7e8cd2f0`（679M）。**`.gitignore` 追加 `.worktrees/`（提交 `53ea5ea`）对部署工具无效** —— 实测归档体积只涨了 12 字节（正好是新增那一行），说明它不读 `.gitignore`、只按名字跳过 `node_modules`。最终用 `git archive HEAD` 导出的已跟踪源码暂存副本（2,320,380 字节）作为 `source_path` 完成部署，暂存目录用完即删。
- 遗留：只要该 worktree 还留在仓库内，后续每次部署都要重复「暂存副本」这一步，或先把 worktree 移出仓库 / 归档证据后删除。

## 未发布 — 学生与老师改「抽象玩偶」风格 + 学生外观按 id 随机（D56，2026-12-11）

### 变更
- **学生建模改为抽象玩偶风格**（新增 `src/renderer/studentGeometry.ts`，`src/renderer/characters.ts` 重写）：头大身小、无脖子、五官图形化、圆胖四肢。头部相关几何（头 / 脸 / 发 / 眼镜 / 耳机 / 创可贴）全部做在单位球上，共用同一实例矩阵（椭球三轴缩放），永远对齐。
- **学生外观不再千篇一律**（新增 `src/renderer/studentLooks.ts`）：`studentLook(id)` 用 8 个 FNV-1a 哈希流取 32 字节，每个维度各取各的字节 —— 4 种躯干体型（bean / box / tube / bell）× 胖瘦 0.78~1.32、4 种头型、13 种头顶（12 种发型 + 毛线帽）、6 种脸、3 种袖长、3 种下装（裤 / 短裤 / 裙）、4 种领饰（无 / 领带 / 蝴蝶结 / 围巾）、4 种鞋、眼镜 3 态、耳机、创可贴、身高 1.48~1.72（三角分布集中在 1.6）、四肢长短与粗细、头大小。外观**只由 id 决定，与 role 无关**。
- **老师建模改为抽象玩偶风格**（`src/renderer/teacherFigure.ts` 重写）：大头 + 秃顶两鬓 + 大鼻子 + 大圆眼镜 + 八字胡 + 粗眉 + 西装（翻领 / 衬衫 V 区 / 红领带 / 袖口）；保留枢轴组步态与写板书动作。
- **关节与配件的 6 类缺陷**（均在预览页截图里发现并修掉）：
  1. 两段胶囊只在关节一点相接、膝盖 / 手肘能看穿 → `limbGeometry()` 改为圆柱段铺满 y∈[-1,1]、两端半球帽以关节为球心外鼓（帽纵向半径 0.36）；`limbGeometrySized` 同步。
  2. 修 1 之后两个球帽半径几乎相同，关节出现 Z-fighting 斑点 → 下段比上段细：学生 `armT=0.1*limb` / `foreT=0.07*limb` / `thighT=0.14*limb` / `shinT=0.098*limb`（单位肢体近端半径 0.5T、远端 0.4T，所以要求 0.4×上段粗 > 0.5×下段粗）；老师改真实尺寸半球帽，肘 0.064 > 0.056、膝 0.08 > 0.07，帽同球心、大半径包小半径。
  3. 关节交线锯齿 → 肢体分段 10 → 14 边（帽高度段 5 → 6）；为抵消面数，髋圆角段 3 → 2、鞋底圆角段 2 → 1。
  4. 领带 / 围巾尾被躯干胸前斜面吃掉一半（表现为胸口一块方形色块）→ `putTorso` 新增 `chestZ(ly)` / `chestSlope` / `putOnChest()`，沿胸前斜面摆放；围巾尾拆成独立 `scarfTail` 网格并偏置 `x = 0.042*neckS`（否则和领带分不清），躯干太矮时按 `min(SCARF_TAIL_H, torsoH*0.62)` 缩短。
  5. 裙子几何按半径当直径用导致过宽（最宽约 1.06m）、坐姿平铺时厚达 0.22m → `skirtGeometry` 改单位直径（上沿 0.5 / 下沿 0.6），站立缩放 `(hipW, 0.27, torsoD*depthBottom*1.12)`、平铺 `(hipW, 0.32, 0.1)`。
  6. 创可贴是横躺的浅色方块（正面像一根灰杠）→ 改为斜贴（`rotateZ(0.32)`）的胶布 + 白垫两块盒子合并（顶点色）；趴姿鞋尖扎进地板 → 鞋 pitch `-1.3` → `Math.PI`（脚背贴地、脚尖朝后、鞋底朝上），趴姿头 pitch `-0.6` → `-0.35`（脸更可见）。
- **头顶高度放宽成一条带**：`standTop = look.height`（1.48~1.72）、`seatTop = 1.2 + (height-1.6)*0.55`、`crawlTop = 0.5 + (height-1.6)*0.25`；躯干高度按「头顶目标 − 头高」反推，低于 `minTorsoH=0.2` 兜底。**只画外观，不参与任何判定**：AI 可见性与粉笔命中仍用引擎常量。
- `SceneRenderer` 过时注释更新为「学生：一组 InstancedMesh 部件……其中脸 / 发 / 躯干 / 鞋 / 眼镜各是一组变体网格（外观按 id 哈希决定）」。
- `vite.config.ts` 新增 `base: './'`：构建命令不必再手打 `--base=./`（忘了打会产出绝对路径资源、线上白屏）。不带参数的构建产物与线上完全一致（`assets/index-CZicSFy3.js`，964.47 kB / gzip 264.77 kB），dev 服务器冒烟通过（入口 `/src/main.tsx` HTTP 200），故未重新部署。

### 不做（理由 + 归属）
- 不改 `GameEngine` 与任何玩法数值：动画仍全部由渲染层按位置差与时间推导，不读 `activeTaskId` / `isPlayer` / `suspicionLevel`。
- 外观色一律避开蓝色系（色相 200°~260°）、中性灰用 R=G=B：蓝色校服 `PRANKSTER_TOP = 0x4a86d8` 只留给学生模式「蓝 = 捣蛋队友」的上衣与袖子；老师模式（`disguisePranksters=true`）下捣蛋学生与 NPC 的矩阵和颜色必须逐位相同。
- 老师头不做装饰性左右转；鼻子 / 眼镜 / 胡子保留为「背身 / 回头」的朝向标记。
- 坐姿 NPC 不把手放到脸附近：右手抬到嘴边是玩家判断队友作案的可见线索，NPC 不得伪造。
- 不做按距离的 LOD：面数上涨已用髋 / 鞋底的圆角段抵消，真机帧率未测，留到有真机数据再定。

### 验证
- `tests/characters.test.ts` 重写为 20 项（外观只由 id 决定 / 每个维度都有多样性 / 老师模式不泄露身份 / 学生模式只差上衣颜色 / 无蓝色系 / 姿态与高度 / 趴姿领饰 / 可见线索 / 步态 / 老师）。**突变验证 13 处全部按预期变红、恢复后 20/20 绿**：趴姿领子留在原点、外观不再由 id 决定、发型固定同一款、调色板混入蓝色、老师模式泄露身份、捣蛋队友不穿蓝校服、NPC 左手抬到嘴边、站姿先右后左、瞬移累计步相、老师头左右转、写板书不抬右臂、身高带被破坏、站姿头顶不按目标反推。
- 全量回归 **205/205**（21 个测试文件；D55 的 203 + 角色测试 18 → 20）；`npx tsc --noEmit` 干净；`vite build --base=./` 通过（JS 964.47 kB / gzip 264.77 kB）。
- 标定零漂移（与 D54 / D55 基线逐项一致）：matchsim 躺平 5640,5640,5920,5800,6280,4920,3440,5320 / 谨慎 6240,7760,7480,7840,7480,7880,7080,6560 / 不谨慎 9840,9360,10680,9640,9400,9520,10080,9840；teachersim 32 局 22:10、backDone 637/1872、itemUses smoke 156 / plane 76 / flash 25；calibrate-teacher perfect 3/8（118s）、human 5/8（208s）；slice2 switches=52 rescues=36、items=118 smokes=42。
- 视觉验证：预览页 22 个镜头（24 个 NPC 站姿三连拍明显不重样；13 种发型 / 6 种脸 / 4 体型 × 胖瘦 / 4 种领饰 / 裙子 / 创可贴 / 眼镜 / 耳机；学生模式 4 名捣蛋队友蓝袖子清晰可辨、抬手到嘴边的线索可见；老师模式同样 4 人无蓝色差异；老师正面 / 背面 / 写板书三视图；趴姿脚背贴地）+ 游戏内 6 张截图（讲台俯瞰全班、学生模式看前排 / 老师 / 后排、老师模式近看学生、CCTV 画中画内老师强制可见），控制台零报错。
- 外观分布实测（临时测试脚本，跑完即删，按游戏里真实的 28 个 id）：**28 人外观两两不同**；体型 4/4、头型 4/4、发型 13/13、袖长 3/3、下装 3/3、鞋 4/4、眼镜 3/3 全部覆盖，脸 5/6、领饰 3/4（各有一种在这 28 个 id 里没抽到；200 个 id 的多样性测试里 6 种脸与 4 种领饰都出现）；耳机 2 人、创可贴 2 人；站立头顶 1.503~1.671m、躯干宽 0.320~0.525m。
- 面数实测（同上脚本）：学生 **6,906~8,602、平均 7,592** 三角面/人，非空批次 10~15，全班 28 人合计 **212,568** 面；老师 8,380 面 / 30 网格。对比 D55 的 6,011 面/人约 **+26%**。

### 验证边界（重要）
- 截图仍为桌面 Chromium + SwiftShader 软件渲染，**真实 GPU 帧率与移动端表现未测**；面数 +26% 对低端机 / 触屏设备的影响未验证。
- 「不千篇一律」是按 id 哈希的确定性随机：同一 id 每次打开外观不变。28 个真实 id 实测两两不同，但**没有做「同一局内不撞脸」的约束** —— 以后换座位表 / 加人数时，撞发型、撞体型是正常现象。
- 身高带放宽后，渲染出的头顶高度与引擎常量（站 1.6 / 坐 1.2 / 趴 0.5）最多差 ±0.12 / ±0.07 / ±0.03 m；判定仍用常量，所以视觉与判定之间存在最多约 12cm 的错位。
- 动画的连续观感（步频、摆幅）仍未经真人试玩确认。

## 未发布 — 老师与学生角色建模重做（D55，2026-12-10）

### 变更
- **学生角色**（`src/renderer/characters.ts` 重写）：从 8 个图元（圆角方盒躯干/四肢 + 球头 + 半球发壳 + 黑点眼）改为 `head / face / hair[6] / torso / collar / tie / shoulders / pelvis / arms / hands / legs / shoes` 分件 InstancedMesh；头 + 脖子 + 耳朵合并几何、脸（眼 / 高光 / 眉 / 嘴）烘顶点色、锥形躯干、衬衫领、领带、肩头球、两段式胶囊四肢、手球、带鞋底顶点色的鞋；6 种发型（短发 / 斜刘海 / 波波头 / 马尾 / 双马尾 / 丸子头）。
- **外观变体**只由 `studentLook(id)` 的 id 哈希决定（肤色 / 发色 / 发型 / 领带 / 开衫 / 裤子 / 头身比 / 体型），与 `role` 无关；开衫色禁用蓝色系，避免与学生模式「蓝 = 捣蛋队友」信号混淆。
- **老师角色**（新增 `src/renderer/teacherFigure.ts`）：从方盒拼装改为枢轴组（肩/肘、髋/膝摆动）；西装翻领 + 衬衫 V + 红领带 + 袖口 + 粉笔（仅右手、仅写板书时可见）；头 + 耳 + 发 + 镜框/镜梁/镜腿 + 眼/眉 + 鼻子 + 嘴；步态按位移推进，写板书时右臂抬起小幅划动，头只抬头不左右转。
- **共用几何**（新增 `src/renderer/figureGeometry.ts`）：`ellipsoid` / `tinted` / `merge` / `strut` / `torsoGeometry` / `limbGeometry` / `limbGeometrySized` / `shoeGeometry`。
- `SceneRenderer`：删除内嵌 `buildTeacher()` 与 `RoundedBoxGeometry` 引入，改用 `TeacherFigure`（CCTV 渲染时强制可见）；学生更新新增 `time` 参数（呼吸 / 写字 / 张望 / 摆幅平滑）。

### 不做（理由 + 归属）
- 不改 `GameEngine` 与任何玩法数值：动画全部由渲染层按位置差与时间推导，不读 `activeTaskId` / `isPlayer` / `suspicionLevel`。
- 老师头不做装饰性左右转，鼻子与眼镜保留为朝向标记：玩家靠它们判断老师是否背身/回头。
- 坐姿 NPC 不把手放到脸附近：`handRaised`（右手到嘴边）是玩家判断队友是否作案的可见线索，NPC 姿态不能伪造；`stretch` 改用双臂向两侧展开区分。
- 头顶高度只对齐玩法常量（站 1.6 / 坐 1.2 / 趴 0.5），AI 可见性仍用引擎常量，渲染只画外观。

### 验证
- 新增 `tests/characters.test.ts` 18 项（外观一致性 / 姿态与高度 / 可见线索 / 表现层步态 / 老师）。突变验证 7 处全部按预期变红、恢复后 18/18 绿，且突变前后文件哈希一致：趴姿不摆领子、站姿手臂顺序反转、NPC 左手抬到嘴边、老师头左右转、瞬移累计步相、写板书不抬臂、开衫灰蓝回归。
- 全量回归 **203/203**（原 185 + 新 18）；`npx tsc --noEmit` 干净；`vite build --base=./` 通过（JS 954.99 kB / gzip 261.32 kB）。
- 标定零漂移（与 D54 基线逐项一致）：matchsim 躺平 5640,5640,5920,5800,6280,4920,3440,5320 / 谨慎 6240,7760,7480,7840,7480,7880,7080,6560 / 不谨慎 9840,9360,10680,9640,9400,9520,10080,9840；teachersim 32 局 22:10、backDone 637/1872、itemUses smoke 156 / plane 76 / flash 25；calibrate-teacher perfect 3/8（118s）、human 5/8（208s）；slice2 switches=52 rescues=36、items=118 smokes=42。
- 游戏内截图（开发服务器 + Playwright 系统 Chrome，1280×720）：学生模式 5 镜头（座位前 / 老师 / 左 / 后 / 右）+ AI 老师 4 连拍（讲台写板书、侧身、行走中）；老师模式近看学生（无蓝色差异信号）与 CCTV 画中画（CCTV 中老师强制可见，第一人称不画玩家身体）。
- 面数实测（临时测试脚本，跑完即删）：学生 4,734 → **6,011** 三角面/人（+27%），InstancedMesh 批次 8 → 17；老师 7,122 面 / 31 网格。按 28 名学生（24 NPC + 4 捣蛋）计约 16.8 万面，阴影通道再翻一倍。

### 验证边界（重要）
- 截图为桌面 Chromium + SwiftShader 软件渲染（HUD 显示 FPS 2–3 是软件渲染所致），**真实 GPU 帧率与移动端表现未测**；面数增加对低端机 / 触屏设备的影响未验证，必要时可降椭球与胶囊分段做 LOD。
- 行走动画只在渲染层按位置差推进，未与脚步音效同步。
- 截图只覆盖静态构图与少量时刻，动画的连续观感（步频、摆幅）未经真人试玩确认。

## 未发布 — 移动端触屏适配（D54，2026-12-10）

### 新增
- **触屏操作**（`src/renderer/touch.ts` + `src/components/TouchControls.tsx`）：左下摇杆移动、全屏拖动区转视角（未拖动的轻点＝投掷，与降级模式左键同一套 2px 仲裁）、右下按键簇、右上暂停。学生端 8 键（E 按住 / F / C / Q 按住 / 笔记按住 / G / 切人 / 空格按住）+ 5 个道具按钮；老师端 7 键（粉笔 / 板擦 / E / R 按住 / 冲刺按住 / 1 / 2）。
- `InputController` 触摸通道：`setTouchMove` / `setTouchHold` / `setTouchNote` / `pressTouch` / `applyTouchDrag` / `endTouchDrag` / `setTouchMode`；`snapshot()` 中摇杆与键位取更极端者（桌面端摇杆恒 0，零影响）；`pointercancel` 不算投掷。
- **紧凑版 HUD**（`HudOverlay compact`）：触屏下四块面板合并为左上角一栏，道具数量改由触屏按钮显示；CCTV 小窗缩到 176×99 并移到右上（与 `SceneRenderer.CCTV_COMPACT` 同步）。
- **移动渲染策略**：触屏设备 DPR 上限 1.5、关闭泛光；竖屏按目标横向 80° 反推纵向 FOV（上限 100°，避免固定 70° 纵向 FOV 在窄屏把横向视野压到约 39°）。
- `index.html`：`viewport-fit=cover` / `user-scalable=no` 与移动 Web App meta；`index.css`：禁下拉刷新 / 长按选中 / 双击缩放，`100dvh`，道具条竖屏 3+2 两行、横屏一行。

### 不做（理由 + 归属）
- 触屏专属平衡调整（速度曲线、辅助瞄准）：引擎对移动向量归一化，触屏与键鼠等价，改数值会动标定（D37）⇒ 视真机试玩反馈再定。
- 竖屏专用布局：竖屏只保证能玩（FOV 补偿），推荐横屏（manifest `orientation: landscape`）。
- 桌面端 `PointerLock` 路径与降级模式：未改动。

### 验证
- 新增 `tests/touch.test.ts` 22 项（摇杆数学 7 + 触屏通道 15）。突变验证 4 处：去掉死区 → 「中心与死区内输出 0」红；摇杆 y 符号取反 → 4 项红；`endTouchDrag` 忽略 `tap` 参数 → 「pointercancel 不算投掷」红；`snapshot` 忽略摇杆 → 3 项红；全部恢复后 25/25 绿（含 `tests/input.test.ts` 3 项）。
- 全量回归 **185/185**（原 163 + 新 22）；`npx tsc --noEmit` 干净；`vite build --base=./` 通过。
- 标定未变（与 PR #1 修正后基线逐项一致）：matchsim 躺平 5640,5640,5920,5800,6280,4920,3440,5320 / 谨慎 6240,7760,7480,7840,7480,7880,7080,6560 / 不谨慎 9840,9360,10680,9640,9400,9520,10080,9840；teachersim 32 局 22:10、backDone 637/1872、itemUses smoke 156 / plane 76 / flash 25；calibrate-teacher perfect 3/8（118s）、human 5/8（208s）；slice2 switches=52 rescues=36、items=118 smokes=42。
- **真浏览器触屏仿真**（桌面 Chromium + DevTools `390x844x3,mobile,touch` 与 `844x390x3,mobile,touch,landscape`，开发服务器）：
  - 开始界面自动切到「进入教室（学生 · 触屏）」；画布缓冲 585×1266＝390×1.5（DPR 上限生效，设备 DPR 3）。
  - 学生端：F 起身（seated→walking）、C 匍匐（seated→crawling）、摇杆右/左 dx ±0.98、匍匐后前推 dz −0.137 / 后推 dz +0.42、死区内不动、拖动区 yaw −0.27 / pitch −0.18 且不误投、道具按钮 itemsUsed +1、按住 E `interact=true` 松开即 false、暂停→回到开始界面→恢复后 `touchMode=true`。
  - 老师端：粉笔 chalkThrown +1 且体力 75→57（−18）、板擦冷却 2.87s、冲刺 0.4s 移动 0.72m 且体力 −5、拖动转身 yaw π→2π 后 `facingBoard=true`、按住 R `isWritingBoard=true` 且板书进度 0.154、点名册冷却 34.9s、雷达冷却 24.9s。
  - 布局：竖屏与横屏下摇杆 / 道具条 / 按键簇 / HUD / 暂停 / CCTV 边框两两无重叠、无出界、无滚动溢出；控制台无 error/warn。

### 验证边界（重要）
- 以上是**桌面 Chromium 的触屏仿真 + 合成 PointerEvent**，**不是真机**。iOS Safari / Android Chrome 的真实手势（多点触控、边缘返回、地址栏伸缩）、真机帧率与发热均未验证。
- 触屏摇杆**不提供模拟速度**（引擎归一化移动向量），与键鼠等价；手感是否需要速度曲线要等真机试玩。
- 仿真替身不等于真人胜率，6500 / 3000 目标分仍未经真人复核。

## 未发布 — PR #1 代码审查修复与三档处置（2026-12-09）

### 修复（代码审查 P0 / P1 / P2）
- **P0-1 匍匐「桌底玩手机」死代码**：`GameEngine` 的 `walking`/`crawling` 分支此前固定传 `tasks.tick(s, dt, false)`，`phone` 任务（6s / +160）永不推进；改为传 `s.posture === 'crawling' && input.interact`。
  注：AI 侧 `intent.interact` 在 `PranksterAI` 的 crawling 分支里恒为 `false`（直接 `return intent`），故 AI 侧改动**实际不可达**，保留仅为与玩家侧签名对称。
- **P0-2 追击中隐身失效**：`TeacherAI.hasLineOfSight` 漏检 `invisibleTimer`（`Visibility.suspicionRate` 有检），喷了隐身仍被锁死；补检，并要求 `lostSight === 0` 才投掷粉笔。
- **P0-3 特殊任务限次被 Tab 切人绕过**：见 D53（全队共享）。
- **P1-1 CCTV 8 Hz 频闪**：探头轮巡周期（3.5s）与 8 Hz 渲染解耦。
- **P1-2 粉笔哑火误计**：`spawnChalk` 返回 `boolean`，哑火不再发 `chalk_thrown`，`stats.chalkThrown` 不再误增。
- **P1-3 Web Audio 叠响 / 非法参数 / 节点泄漏**：改 `cursor` 串行排程、补 `volume <= 0` 与 `0.0001` 下限守卫、结束时 `panner.disconnect()`。
- **P1-4 催眠中的老师仍响应声音**：`hear()` 补 `sleepTimer > 0` 守卫。
- **P1-5 闪光弹穿墙 / 麻醉针隧穿**：闪光弹见 D52；麻醉针改本帧位移扫描线段判定（积分顺序与 `ProjectileSystem` 半隐式欧拉一致，已核对）。
- **P2-1 `App` 15 Hz 整树重渲染**：拆出 `src/components/HudOverlay.tsx` + `useShallow` 细粒度订阅；修 `wasWriting` 跨局泄漏；移除 `selectRole` 冗余 `setState`（行为等价，由 `[matchKey, role, difficulty]` 副作用接管）；标题版本同步 `v1.0.1`。
- **P2-2 热路径分配**：`rayAabb` 三轴展开零分配；`SceneRenderer` 复用 `solidStudents` / `ghostStudents` 缓冲。

### 本轮审查后的补充修正
- **闪光弹视线判定收窄为「只挡墙与关着的门」**（D52）——初版按 `blocksVision` 全量判定会废掉教室内的闪光弹。
- **修正笔误**：`tests/review_fixes.test.ts` 注释把 `flashRadius` 写成 `4.5m`，实际 `ITEM_EFFECT.flashRadius = 6`。
- **新增 2 项回归测试**（7 → 9）：「无遮挡仍应致盲」「教室内隔课桌仍应致盲」。两项均做突变验证：去掉 tag 过滤 → 隔课桌用例红（exit 1）；`maxDist` 归零 → 无遮挡用例红（exit 1）；恢复后 9/9 绿。

### 标定（按 D37 重跑）

| 指标 | master 基线 | PR 初版 | PR 修正后 |
| --- | --- | --- | --- |
| matchsim 躺平（8 种子） | 5640,5640,5920,5800,6280,4920,3440,5320 | 5240,5640,5920,5800,6280,4920,4680,5320 | **与基线逐项一致** |
| matchsim 谨慎 | 6240,7760,7480,7840,7480,7880,7080,6560 | 6640,7760,7480,7840,7480,7880,7080,6560 | **与基线逐项一致** |
| matchsim 不谨慎 | 9840,9360,10680,9640,9400,9520,10080,9840 | 10200,9360,10680,9640,9400,9520,9720,9840 | **与基线逐项一致** |
| 躺平上限（< 6500） | 6280 | 6280 | 6280 |
| teachersim 32 局 学生/老师 | 22 / 10 | 22 / 10 | 22 / 10 |
| teachersim 背身作案 | 637/1872 | 637/1871 | 637/1872 |
| teachersim 道具使用 | smoke 156 / plane 76 / flash 25 | 同左 | 同左 |
| calibrate-teacher 完美替身 | 学生 3/8、118s | 同左 | 同左 |
| calibrate-teacher 人类化替身 | 学生 5/8、208s | 同左 | 同左 |
| slice2 救人链路 | switches=53 rescues=37 | switches=50 rescues=34 | **switches=52 rescues=36** |
| slice2 道具 | items=118 smokes=42 | items=117 smokes=41 | items=118 smokes=42 |

结论：PR 初版的标定漂移**全部来自 flashbang 的全量遮挡判定**；收窄后三套标定回到 master 基线。
唯一残留差异是 slice2 救人链路少 1 次（switches 53→52、rescues 37→36），**归因未单独隔离**；
候选为 P0-2 的 `lostSight === 0` 粉笔守卫或 P1-4 的 `sleepTimer` 听觉守卫（两者都只改 AI 老师行为）。
32 种子 D51 躺平门仍通过。

### 已知瑕疵（本轮未修，待裁决）
- `flashbang` 用 `isPointVisible(..., maxDist=flashRadius)`，其内部按 **3D 距离** 比较，而外层 `d <= flashRadius` 是**水平距离**。老师眼睛 `y≈1.65`、落点 `y≈0.25` 时，有效水平半径从 6m 缩到约 5.85m。改它会扩大玩家道具有效范围，属平衡改动，故未动。
- `sleep_dart` 扫描取线段上**水平最近点**判断高度区间；若该点 y 落在 `[t.y, t.y+1.8]` 之外而线段上另有满足条件的点会漏判。严格做法是解圆与线段的相交区间。
- `P0-1` 的 AI 侧改动不可达（见上）。

## v1.0.1 — 公开仓库收尾（2026-12-09）

### 新增
- `README.md`（玩法 / 键位 / 运行 / 测试 / 验证边界）与 `LICENSE`（MIT，版权行用 `worst-class-ever contributors`，不含真实身份）。
- **D51：躺平 32 种子永久回归门**。`tests/matchsim.test.ts`「玩家躺平必输」从 8 种子扩为 32 种子。
  扩样实测（`targetScore=999999` 量上限）：躺平 min 3360 / max 6280 / mean 5344，**0/32 过线**；
  谨慎（greedy）28/32 过线（min 5480）；不谨慎（sloppy）32/32 过线（min 7880）。目标分 6500 不变。

### 工程
- `package.json` / `package-lock.json`：`name` → `worst-class-ever`、`version` → `1.0.1`（原 0.5.0 与 CHANGELOG 脱节）。
- `dist/` 用 D49 之后的代码重新构建（此前构建早于 D49）。
- 仓库公开：https://github.com/charlesnty612/worst-class-ever （PUBLIC / master）。

### 脱敏与清理
- 历史二次脱敏：`HANDOFF.md` 全历史的本机项目路径（14 处）→ `<repo>`、临时目录路径（3 处）→ `<tmp>`，force push（仓库刚公开、无外部协作者）。
- 本地删除 `slice-3b`（实证：与 master 的 render-f 提交仅差 1 行脱敏文档，代码零损失）、`backup/pre-public-scrub`（脱敏前备份，公开历史已验证）、`refs/original/refs/heads/master`（filter-branch 产物）。

## v1.0.0 — 办公室 + 门实体 + 新任务/道具 + 3D 音效 + 难度/成绩单/PWA（2026-12-09）

### 新增（玩法）
- **办公室**：教室后墙外的独立房间（`x∈[-2.25,2.75]`、`z∈[12.0,15.0]`），后墙开两个门洞
  （门 A `x∈[-1.75,-0.75]`、门 B `x∈[0.75,1.75]`），构成「教室后门 → 走廊 → 门 A → 办公室 → 门 B →
  教室后过道」环路。**教室内几何一个都没动**（座位、碰撞、寻路、身高、目标分、AI 全部保持）。
  寻路网格 104×98 → 104×124；新增 `office_desk` / `office_cabinet` 家具碰撞盒。
- **门实体系统**（`src/core/DoorSystem.ts`）：两扇门默认关闭，关闭时挡站立 / 匍匐 / **视线**；
  任何角色进 1.2m 自动开（0.4s 动画，逻辑立即放行），2s 无人自动关；开门发 `loudness=35 / radius=4` 声波。
  引擎 `colliders` 改为 getter，返回「静态 + 关着的门」。
- **AI 老师办公室巡逻**（D42）：每次进入巡逻以 35% 概率走办公室回路，随机数走独立流，不扰动回马枪序列。
- **三个只对玩家开放的特殊任务**（D43，全部限次）：跨排传小纸条（写 2s 不抬手、再按 G 传出，+180，限 3 次）、
  讲台粉笔盒调包（+220，限 1 次，且老师下一次粉笔哑火）、偷吃老师午饭（+350，限 1 次）。
- **四件新道具**：学生 5 槽（新增隐身喷雾 6s、催眠麻醉针 命中老师定身 4s）；
  老师 2 槽（随机点名册：从全体学生抽 2 人、作案者呛咳暴露；声源定位雷达：3s 内高亮声波圆环）。
- **统计**：`GameEngine.stats` 汇总成绩单用数据（按任务得分 / 抓捕 / 开溜 / 解救 / 退场 / 道具 / 粉笔 / 误抓 / 开门 / 点名 / 雷达 / 麻醉针）。

### 新增（表现 / UI）
- `src/renderer/OfficeBuilder.ts`：地板、矿棉板吊顶、灯、办公桌、午饭盒 + 保温杯、文件柜、门套、按 `open` 转动的门扇。
- 隐身学生走独立半透明 InstancedMesh 组（opacity 0.35）；声源雷达画贴地扩散红环。
- `src/audio/AudioManager.ts`（D45）：Web Audio 程序化合成 + `PannerNode`，18 种声音，监听者跟随相机，
  无 AudioContext 时静默降级。**纯表现层**。
- 三档难度入口（实习老师 / 严厉班主任 / 魔鬼教导主任）；HUD 扩展（5 槽道具、特殊任务提示、老师道具冷却、雷达计时）；
  **详细成绩单**（作案明细表 + 过程统计 + 小队名册）。
- PWA（D46）：`public/manifest.webmanifest` + 192/512 图标（`scripts/gen-icons.mjs` 纯 Node 手写 PNG 编码，零外部素材），
  `index.html` 挂 manifest 与 theme-color。不做 Service Worker 离线缓存。

### 修复
- 首个捣蛋学生的名字从「你」改为「大壮」。名字是实体属性不是 UI 代词：老师模式下四名捣蛋学生全是 AI，
  成绩单名册会出现「你：端坐」这种指代错乱（2026-12-09 浏览器验收发现）。学生模式 HUD 仍用「（你）」标注当前角色。

### 平衡修正（D47）
- AI 捣蛋学生的**隐身喷雾触发条件按 D43 原文收紧**：从「flee 模式下老师进 3m 就喷」改为
  「已被老师锁定追捕（`teacher.targetId === me.id`）且 ≤3m」。原实现只判距离、没判 D43 写明的「被追」。
- 归因（单进程、运行时改数据常量的扫描）：办公室巡逻概率 0.35→0.25 / 0.20 **逐局数字与基线完全相同**
  （老师模式仿真里的老师是 headless 替身策略、根本不走 `TeacherAI`，办公室巡逻对它零影响）；
  关掉 AI 的喷雾 + 麻醉针 → 22 胜。超界来自 AI 新道具，不是办公室。

### 裁决追加（D49 / D50，2026-12-09 用户授权自行裁决）
- **D49：AI 捣蛋学生不使用隐身喷雾与麻醉针**，删掉 PranksterAI.tryEscapeItem 里的两个分支；
  AI 逃生时照旧只扔烟雾弹 / 闪光弹。道具仍留在 AI 背包里，学生模式下玩家 Tab 切到该队友可以自己用。
  依据：实测老师模式 32 局 0 次、学生模式 8 局仅 1 次喷雾；根因是玩家当老师时 teacher.targetId 只在
  逮捕后押送阶段被设置，而押送中的学生是 escort 姿态、不进 flee ⇒ 在真人老师模式下永远触发不了，
  恰好是 D43 想让它们起作用的模式。要让它真生效只能改成距离 / 怀疑度触发，而那正是把老师模式
  推到 25/32 超界的规则。**代价：D43 里「AI 逃生时保守使用新道具」这半句作废。**
- **D50：学生模式目标分维持 6500**。躺平上限 6280、距目标 220 分余量，断言仍成立；
  削办公室巡逻会削弱 D36 明确要的办公室压力，改目标分则抬高真人难度而无法用真人试玩验证。

### 标定（按 D37 重跑，新旧数字）

| 项 | v1.0 之前 | v1.0 之后 |
| --- | --- | --- |
| teachersim 32 局（种子 11~42）学生 / 老师胜场 | 21 / 11 | **22 / 10**（收紧前 25 / 7，超 ≤24 上界） |
| teachersim 平均时长 | 198s | 196s |
| teachersim 背身作案完成 | 636/1876 | 637/1872 |
| calibrate-teacher 完美替身（1~8） | 学生 3/8 胜、118s | 学生 3/8 胜、118s |
| calibrate-teacher 人类化替身（1~8） | 学生 5/8 胜、208s | 学生 5/8 胜、208s |
| matchsim 救人链路 | switches=54 rescues=38 | switches=53 rescues=37 |
| matchsim 道具 | items=118 smokes=42 | items=118 smokes=42 |
| matchsim 躺平上限（8 种子） | 4800~5640 | **3440~6280**（仍 < 6500，但余量 860 → 220） |
| matchsim 谨慎 | 6240~7880 | 6240~7880 |
| matchsim 不谨慎 | 9360~10680 | 9360~10680 |

「之前」一列是上一轮记录的 console 输出（不是断言），「之后」是本轮 `--silent=false` 实跑。
matchsim 的断言本身是范围型（`>0` / `<6500` / `>6500×1.3` / 谨慎胜场 ≥4），全部仍然成立。

### 验证
- `npx tsc --noEmit` 干净；快测试集 **14 文件 133 项全绿**；三套标定 **15 项全绿**；`npm run build` 通过。
- 浏览器（内置 Browser，dev server 5173，降级模式）：开始界面三档难度 / 5 槽道具 / 特殊任务提示；
  办公室、办公桌、午饭盒渲染正常；靠近门 B 自动开门（`doorsOpened=1`、`open=1`）；隐身学生半透明；
  老师模式雷达圆环 + 老师道具 HUD + CCTV 画中画；详细成绩单；音频（`AudioContext` running、开门声 `played=1`、
  监听者跟随相机）。控制台零报错。
- PWA：preview 4173 上 `manifest.webmanifest` 200（`application/manifest+json`）、`icon-192/512.png` 200、
  `index.html` 已挂 manifest。
- 突变验证（本轮新增测试的三项）见 `bb76561` 提交说明。

### 已知问题
- **AI 队友不使用隐身喷雾与麻醉针**（已裁决，见上面 D49）：这两件道具只有玩家能用。
  原本 D43 打算让 AI 队友逃生时保守使用，实测触发不了（真人老师模式下永远不可达），已按 D49 删掉分支。
- **学生模式「躺平」上限余量缩小**：最大 6280 分，距目标 6500 只剩 220 分（办公室巡逻让 AI 老师有 35% 概率离堂）。
  断言仍成立，但余量比 v1.0 之前（860 分）薄。
- 浏览器验收边界：内置 Browser 拿不到 PointerLock，全部走降级模式；软件渲染下 FPS≈1，未做性能结论；
  未在浏览器里跑完整一局，胜率结论仍来自无头仿真。

### 排查记录（方法教训）
- 归因实验第一版把两个「改源码」的实验并行跑，两个 vitest 进程读到了对方 `sed` 改过的文件，
  结论（「两个因素单独都能修好」）**作废**。改用「运行时改数据常量 + 单进程扫描」重做后才拿到可信数字。
- 顺带发现：vitest 默认不打印**通过**用例的 `console.log`，要看标定数字必须加 `--silent=false`。

## v0.8.1 — 收尾交付：D31 裁决 + 吊顶网格 + 合并回 master（2026-12-09）

### 决策
- **D31 裁决：维持现数值不变，判定为设计取舍而非缺陷。** 玩家板书没有硬上限
  （`writing = input.writeBoard && onPodium && facingBoard`，按住 R 可一直写），
  连续写 ≥5s（1s 门槛 + 4s 读条）开溜即成功；实测 5.5s / 7s 开溜成功、4s / 4.5s 放不走。
  若把 4s 义务段调成足以放走学生，老师每 35s 一次的强制板书会**自动放走所有罚站学生**，
  罚站机制直接失效。32 局 DoD `escapes=0` 来自无头老师替身「写满义务段就停」，不是概率。
- 新增 D34：本轮收尾不含 v1.0 路线图（办公室 / 门实体 / 偷午饭、补齐 2 任务 + 4 道具、
  3D 音效、成绩单、PWA）——那是 Milestone 2 的新版本特性，不是遗留缺陷。

### 新增
- `tests/escape_window.test.ts` 新增 2 项边界看守：连续板书 5.5s 开溜成功 / 4.5s 仍放不走。
  突变验证：`escapeHoldSec` 4→3 时该用例变红，恢复后复绿。
- `textures.ts` 新增 `ceilingTileTexture()`；天花板由纯色改为矿棉板吊顶网格。
  贴图同时用作 `map` 与 `emissiveMap` —— 天花板是自发光材质，只给 `map` 板缝会被自发光冲掉。
- 截图证据 `gui-test-screenshots/final_teacher_ceiling_tiles.png`（生产构建、1280×720）。

### 验证
- `npx tsc --noEmit` 干净；`npx vitest run` **15 文件 128 项全绿**；`npm run build` 通过。
- 浏览器实测（内置 Browser，生产构建 `vite preview`）：老师模式 60 FPS、控制台零报错。

### 排查记录（结论：不是缺陷）
- 老师模式开局约 3 秒，画面中部出现大片白雾，一度被误判为泛光过强 / 天花板过曝。
  关闭泛光后雾仍在、CCTV 画中画里也有 ⇒ 是场景里的真 3D 物体；约 30 秒后自行消失
  ⇒ **AI 队友开局丢烟雾弹遮监控**（`PranksterAI.tryBlindCameras`），属设计行为。
  排查期间试过泛光阈值 1.5→1.9、天花板自发光 0.5→0.32，均无效，**已全部还原为原值**。
## v0.8.0 — 美术重构 E：调色收尾 + 角色补手 + 家具接地暗斑（2026-12-08）

### 新增
- 学生新增第 8 个 InstancedMesh「手」：袖口末端露出肤色球，角色不再像方管拼的。
  坐姿搭在桌面、站姿垂在身侧、趴姿前伸；手与手臂共用同一个索引，永远对齐。
- `textures.ts` 新增 `contactShadowTexture()`；`DeskInstancer` 新增**课桌接地暗斑**：
  每套课桌一块软边椭圆黑影（烘焙式 AO），盖住课桌 + 椅子占地。1 次 draw call，零伪影。
  没有它低多边形家具会「浮」在地板上。
- 校色新增 `saturation`（1.08）：书本封面、校服、木色更饱满。

### 决策
- 新增 D32：美术重构全程纯 three.js 程序化，不装 Blender、不引入外部图片或 GLB；只改渲染层。
- 新增 D33：环境光遮蔽用课桌接地暗斑而不是全屏 GTAO —— GTAO 会把烟雾 Sprite 当成不透明四边形
  写进法线/深度通道，烟团周围会出现方形「无 AO」区域，且要把整个场景再渲一遍。

### 验证
- `npx tsc --noEmit` 干净；`npx vitest run` **15 文件 126 项全绿**；`npm run build` 通过。
- 浏览器实测（内置 Browser，降级模式）：手部可见、课桌下方明显变暗（接地感）、整体更饱和；
  **60 FPS**，控制台零报错。
- GL 渲染器确认为真 GPU（AMD Radeon 8060S，ANGLE/D3D11），因此此处测得的 60 FPS 有参考意义。

### 已知问题
- 纸飞机白底对比度低，飞行中不够醒目。
- 学生仍缺脖子与领口；老师只有朝向标记级的五官。
- 天花板是大面积纯色，只有两根灯管，略显空。
- D31（开溜窗口 × 板书时长的数学死锁）仍未修。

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

### 阶段 A 环境（`8624878`）
- 新增 `src/renderer/textures.ts`：全部贴图用 2D canvas 程序化生成（木地板、水磨石、黑板板书、横幅、挂图、
  黑板报、木纹、书封面），确定性 mulberry32 种子。
- 重写 `ClassroomBuilder`：墙裙 + 踢脚线、天花板与日光灯、窗框/玻璃/窗台、门套、黑板框 + 板槽 + 粉笔、
  挂钟、后墙黑板报、课程表/奖状/标语挂图、圆角木纹讲台、地面阳光光斑；装饰贴墙凸出 <=3cm，不进可行走区。
- `SceneRenderer`：HemisphereLight + 带 2048 阴影的太阳方向光 + 天花板补光 + 黑板灯；ACES 色调映射。

### 阶段 B 课桌椅与光影校准（`8fa529c`）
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
