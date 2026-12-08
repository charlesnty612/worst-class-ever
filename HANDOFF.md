# 交接文档（HANDOFF）· 2026-12-08 · Slice 3b 收尾完成

## 一句话状态

Slice 0 / 1 / 朝向修正 / Slice 2 / Slice 3a / **Slice 3b 老师模式收尾**均已完成。
当前分支为 `slice-3b`，基线为 `2b08cb8`；老师模式不再处于“8 局全负、平均 70 秒”的失衡状态。
最终 **124 项无头测试全绿（14 文件）**，生产构建通过，双阵营有 Browser Use 实测与最终截图。

## Slice 3b 已交付

- **平衡与仿真**：完美 / 人类化两类老师替身；独立目标分 `TEACHER_MODE.targetScore=3000`；
  1~8 号种子标定，11~18 号种子独立 DoD；每局作案、背身成功率、烟雾、板书、误抓与卡死均有断言。
- **CCTV**：两台后墙平行探头，24 席端坐 / 11 席匍匐可见并保留真实盲区；
  `wouldFlag` 与引擎共用感知；256×144、8Hz 双探头 RT 画中画，水平 / 垂直 FOV 正确换算。
- **AI 学生**：识别监控、准备作案才丢遮罩烟、最后一颗留逃生、逃跑避开受监控桌底；
  玩家老师板书与开溜窗口改用真实板书状态，连续写满 1s 才开窗。
- **老师 HUD / 操作**：体力、板书期限与进度、武器冷却、误抓红字、闪光白屏、
  可疑座位列表（只有座位号）、阵营入口与操作说明；`App.tsx` 使用 `engine.cameraEye()`。
- **公平性**：老师模式禁止灵魂切人 / 自动接管；学生统一外观配色；作案 toast 不泄露座位身份。
- **输入**：C/F/Tab/道具/粉笔/黑板擦/逮捕全部支持 0-tick 暂存与帧内单次消费；
  降级模式拖动只转视角，未拖动单击在松手时投掷。

## 最终标定

| 老师替身 | 老师 / 学生胜场 | 平均时长 |
| --- | --- | --- |
| 完美（零反应延迟、无瞄准噪声、主动避免误抓） | 5 / 3 | 118s |
| 人类化（0.4~0.8s 反应、8° 瞄准噪声、25% 逮捕误操作） | 3 / 5 | 208s |

独立 DoD：8 局合计作案发起 522 次；背身发起 487 次、完成 171 次（35.1%）；
学生 7 胜 / 老师 1 胜，时长 146~240s，所有标定与 DoD 对局 `stuckTotal=0`。

## 学生模式回归结论

在原始 HEAD 与最终代码分别跑 `tests/matchsim.test.ts`，以下数字逐项一致：

- `switches=54`、`rescues=38`、`items=118`、`smokes=42`。
- 躺平 4800~5640 / 谨慎 6240~7880 / 不谨慎 9360~10680。

旧 HANDOFF / CHANGELOG 中的 25/16/47/16 是旧摘要记录误差，**不是 Slice 3 回归**。

## 验证证据

```text
全量：14 个测试文件，124 项测试通过
构建：npm run build 通过（Vite 仅有主 chunk >500kB 的体积提示）
突变：撤掉粉笔暂存 / 切人守卫，两条对应测试均变红；恢复后 30 项定向测试全绿
```

Browser Use（1280×720）最终实测：双阵营实时 60 FPS；老师 CCTV、粉笔、板书超时、AI 得分、
可疑座位号，以及学生纸飞机 ×3→×2 都有 DOM 与截图交叉证据。
截图在 `gui-test-screenshots/`，设计文档 §14 列出逐文件说明。

详细决策见 `DESIGN_PLAN.md` D22~D30；完整变更见 `CHANGELOG.md` Slice 3b 与 §14。

## 验证边界（不是隐藏完成项）

- 本轮 Browser Use 不支持坐标右键，画布语义右键也超时；黑板擦由单测与无头仿真覆盖，
  未声称本轮浏览器右键通过。
- 按住 W/E/R 与 PointerLock 下鼠标视角未在本运行时完整验证。
- 未用注入脚本快进整局；本轮没有伪造浏览器整局胜率或结算截图。
- 仿真替身不等于真人胜率，3000 分仍需后续真人手感复核。

## 之后（v1.0+，不属于 Slice 3 遗留）

- v1.0：办公室 / 门 / 偷午饭、补齐任务道具、3D 音效、三档难度、成绩单、PWA。
- v1.1+：晚自习 / 微机室、无尽词条、本地成就、GLB 插槽。
- 真人试玩后，再决定是否同时调整学生模式的 `feintProb` / `SUSPICION`。

## 复现命令

```bash
cd '<repo>'
npm test
npm run build
npx vitest run tests/matchsim.test.ts --silent=false
npx vitest run tests/calibrate-teacher.test.ts --silent=false
npx vitest run tests/teachersim.test.ts --silent=false
npm run dev -- --host 127.0.0.1 --port 5173
```

## 环境：UU / 后台桌面

本轮只使用 Browser Use，**没有启动 Computer Use**；结束时检查无
`minimax-background-desktop` / `minimax-computer-use` 进程，因此没有再次抢占 UU 会话。

此前事故的教训仍有效：使用 Computer Use 会重新拉起独立后台桌面，UU 服务端可能跟进该会话。
若以后必须使用，结束后要关闭后台桌面宿主、清理残留会话，并将 `GameViewerService` 重启回控制台会话；
优先使用 Browser Use 可避免这条风险路径。
