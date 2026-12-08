# 交接文档（HANDOFF）· 2026-12-09 · 交付版

## 一句话状态

美术重构 A~E 与 Slice 3b 全部完成，**已合并回 `master`**；D31 已裁决为设计取舍（非缺陷）。
全量 **15 文件 128 项测试全绿**、`tsc --noEmit` 干净、生产构建通过；
浏览器（生产构建）老师模式 **60 FPS、控制台零报错**。
本轮**未做** v1.0 路线图（见 `DESIGN_PLAN.md` D34）。

## 本轮（2026-12-09）做了什么

1. **D31 裁决**（原登记为「玩家老师只写一段 4s 板书时学生开溜在数学上不可能」）：
   读码确认玩家板书**没有硬上限**（`writing = input.writeBoard && onPodium && facingBoard`），
   连续写 ≥5s（`escapeRequiresBoardSec` 1s + `escapeHoldSec` 4s）开溜即成功；
   实测 5.5s / 7s `escapes=1`、4s / 4.5s `escapes=0`。
   若把 4s 义务段调成足以放走学生，老师每 35s 一次的强制板书会**自动放走所有罚站学生**，
   罚站机制直接失效。结论：维持数值不变，判为设计取舍。**未改任何玩法数值**
   ⇒ 3000 分标定与学生模式零回归基线都没动。
2. **新增 2 项边界看守测试**（`tests/escape_window.test.ts`），并做突变验证
   （`escapeHoldSec` 4→3 ⇒ 4.5s 用例变红，恢复后复绿）。
3. **天花板补矿棉板吊顶网格**（`ceilingTileTexture`）：纯渲染层，零玩法影响。
4. **合并**：`slice-3b` → `master`（fast-forward）。
5. **清理**：别的会话遗留的 5173 dev server 与空工作树目录（见下）。

## 遗留清理结果

- 别的会话遗留的 Vite dev server（PID 46376，2026-12-08 21:51 启动，占 5173）：
  本轮查看时**已自行退出**，端口已释放，无需强杀。
- 空目录 `<local-worktree-path>` 与其父目录 `dea7`：
  `rmdir` 删除成功（目录已空）。**未强杀 `ZCode.exe`** —— 它的 20 个进程是同一个客户端的
  渲染 / 工具子进程，为一个空目录杀掉它可能中断别的会话，收益为零、风险非零。
- `git worktree list` 只剩主仓；仓库外无残留工作树。

## 最终标定（沿用，未改动）

| 老师替身 | 种子 | 老师 / 学生胜场 | 平均时长 |
| --- | --- | --- | --- |
| 完美（零反应延迟、无瞄准噪声、主动避免误抓） | 1~8 | 5 / 3 | 118s |
| 人类化（0.4~0.8s 反应、8° 瞄准噪声、25% 逮捕误操作） | 1~8 | 3 / 5 | 208s |
| 人类化 · 独立 DoD | 11~42（32 局） | 11 / 21 | 198s |

独立 DoD 明细：背身作案 636/1876 完成（33.9%）、`rescues=18`、`escapes=0`、`stuckTotal=0`、
`cameraSmokes<=4` 全部成立。`escapes=0` 的原因见上面 D31 裁决（替身只写满义务段就停）。

## 验证证据

```text
全量：15 个测试文件，128 项测试通过（126 + 本轮新增 2 项）
类型：npx tsc --noEmit 干净
构建：npm run build 通过（Vite 仅有主 chunk >500kB 的体积提示）
突变：escapeHoldSec 4→3 ⇒ 新增边界用例红；恢复后复绿
浏览器：生产构建 vite preview（4173）老师模式 60 FPS、控制台零报错
```

截图：`gui-test-screenshots/final_teacher_ceiling_tiles.png`（1280×720，生产构建）。

## 验证边界（不是隐藏完成项）

- Browser Use 不支持坐标右键与 `mouse.down/up`：黑板擦由单测与无头仿真覆盖，未在浏览器实测。
- 按住 W/E/R 与 PointerLock 下鼠标视角未在真实浏览器完整验证。
- 未用注入脚本快进整局；浏览器结算页沿用既有链路证据，未伪造整局浏览器胜率。
- 仿真替身不等于真人胜率：3000 分仍应由真人试玩复核。
- **开局白雾**：老师模式开局约 3 秒，AI 队友就会丢烟雾弹遮监控，画面中部会白一片约 6 秒。
  这是设计行为（`PranksterAI.tryBlindCameras`），不是渲染缺陷；但对真人老师来说开局观感偏冲，
  若要改善应调 AI 的首分钟烟雾策略 —— 属玩法改动，本轮未动。

## 之后（v1.0+，不属于本轮）

- v1.0：办公室 / 门实体 / 偷午饭、补齐 2 任务 + 4 道具、3D 音效、三档难度 UI、成绩单、PWA。
- v1.1+：晚自习 / 微机室、无尽词条、本地成就、GLB 插槽。
- 真人试玩后，再决定是否调整学生模式 `feintProb` / `SUSPICION`，以及上面提到的开局烟雾节奏。

## 复现命令

```bash
cd '<repo>'
npm test
npm run build
npx vitest run tests/escape_window.test.ts
npx vitest run tests/calibrate-teacher.test.ts --silent=false
npx vitest run tests/teachersim.test.ts --silent=false
npm run dev -- --host 127.0.0.1 --port 5173
npx vite preview --host 127.0.0.1 --port 4173
```
