# 交接文档（HANDOFF）· 2026-12-09 · v1.0

## 一句话状态

v1.0 路线图全部做完：办公室（真房间 + 双出口）、门实体系统、三个新任务、四件新道具、3D 空间音效、
三档难度入口、详细成绩单、PWA（可安装）。核心逻辑在 `feat(v1.0-core)` 提交，表现层 / UI / PWA 在本次提交。
快测试集 **14 文件 133 项全绿**、三套标定 **15 项全绿**、`tsc --noEmit` 干净、`npm run build` 通过；
浏览器（内置 Browser）逐项实测、控制台零报错。**已公开**：https://github.com/charlesnty612/worst-class-ever （PUBLIC / master）。

## 本轮做了什么

1. **办公室 + 双门 + 门实体**：教室后墙外的独立房间，后墙两个门洞；门默认关（挡站立 / 匍匐 / 视线），
   1.2m 自动开、2s 自动关、开门发声波。**教室内几何一个都没动**。
2. **AI 老师办公室巡逻**（D42）：每次进入巡逻 35% 概率走办公室回路，随机数走独立流。
3. **三个只对玩家开放的特殊任务**（D43，全部限次）：跨排传小纸条 / 讲台粉笔盒调包 / 偷吃老师午饭。
4. **四件新道具**：学生 5 槽（+隐身喷雾、催眠麻醉针）、老师 2 槽（随机点名册、声源定位雷达，D44 只给玩家老师）。
5. **渲染**：办公室与家具、按 `open` 转动的门扇、隐身学生半透明幽灵组、雷达贴地红环。
6. **3D 音效**（D45）：`src/audio/AudioManager.ts`，18 种程序化声音 + `PannerNode`，纯表现层。
7. **UI**：三档难度入口、HUD 扩展（5 槽道具 / 特殊任务提示 / 老师道具冷却 / 雷达计时）、详细成绩单。
8. **PWA**（D46）：manifest + 192/512 图标（`scripts/gen-icons.mjs` 纯 Node 手写 PNG），不做 Service Worker。
9. **一处平衡修正（D47）**：AI 学生的隐身喷雾触发按 D43 原文收紧为「已被锁定追捕且 ≤3m」；
   **一处命名修复**：首个捣蛋学生名字「你」→「大壮」（老师模式成绩单指代错乱）。

## 最终标定（v1.0 重跑）

| 老师替身 | 种子 | 老师 / 学生胜场 | 平均时长 |
| --- | --- | --- | --- |
| 完美（零反应延迟、无瞄准噪声、主动避免误抓） | 1~8 | 5 / 3 | 118s |
| 人类化（0.4~0.8s 反应、8° 瞄准噪声、25% 逮捕误操作） | 1~8 | 3 / 5 | 208s |
| 人类化 · 独立 DoD | 11~42（32 局） | **10 / 22** | 196s |

独立 DoD 明细：背身作案 637/1872 完成、`rescues=17`、`escapes=0`、`stuckTotal=0`、`cameraSmokes<=4` 全部成立；
AI 道具用量 smoke_grenade=156 / paper_plane=76 / flashbang=25；隐身喷雾与麻醉针 AI 不用（D49）。
`escapes=0` 的原因见 D31 裁决（替身只写满义务段就停）。

学生模式（8 种子）：躺平 3440~6280、谨慎 6240~7880、不谨慎 9360~10680（目标 6500）。
新旧数字对照见 `CHANGELOG.md` v1.0.0 的标定表。

## 已裁决（2026-12-09，用户授权自行裁决）

1. **AI 捣蛋学生不使用隐身喷雾与麻醉针**（D49）。删掉 `PranksterAI.tryEscapeItem` 里的两个分支，
   AI 逃生时照旧只扔烟雾弹 / 闪光弹；道具仍留在 AI 背包里，学生模式下玩家 Tab 切到该队友可以自己用。
   依据：实测老师模式 32 局 0 次、学生模式 8 局仅 1 次喷雾；根因是玩家当老师时 `teacher.targetId`
   只在逮捕后押送阶段被设置，而押送中的学生是 escort 姿态、不进 flee ⇒ 在真人老师模式下永远触发不了，
   恰好是 D43 想让它们起作用的模式。要让它真生效只能改成距离 / 怀疑度触发，而那正是把老师模式
   推到 25/32 超界的规则（D47）。**代价：D43 里「AI 逃生时保守使用新道具」这半句作废。**
2. **学生模式目标分维持 6500**（D50）。躺平上限 6280、距目标 220 分余量，断言仍成立；
   削办公室巡逻会削弱 D36 明确要的办公室压力，改目标分则抬高真人难度而我无法用真人试玩验证。
   留给真人试玩后再定。
3. **躺平余量用 32 种子回归门看守**（D51）：扩样实测躺平 0/32 过线（min 3360 / max 6280 / mean 5344），
   谨慎 28/32、不谨慎 32/32 过线；matchsim 躺平用例扩为 32 种子永久门，目标分 6500 不变。
4. **公开仓库**：https://github.com/charlesnty612/worst-class-ever （PUBLIC / master），
   全历史两次脱敏（本机用户路径 + D 盘项目路径），只推 master。

## 验证证据

```text
快测试集：14 个文件，133 项通过
标定：matchsim + teachersim + calibrate-teacher，3 文件 15 项通过（--silent=false 才看得到数字）
类型：npx tsc --noEmit 干净
构建：npm run build 通过（仅主 chunk >500kB 的体积提示）
浏览器：dev server 5173 + 内置 Browser（降级模式），逐项取值 / 截图验证，控制台零报错
PWA：preview 4173 上 manifest（application/manifest+json）/ icon-192 / icon-512 均 200
```

浏览器实测项：开始界面三档难度 + 5 槽道具 + 特殊任务提示；办公室 / 办公桌 / 午饭盒渲染；
靠近门 B 自动开门（`doorsOpened=1`、`open=1`）；隐身学生半透明；老师模式雷达圆环 + 老师道具 HUD + CCTV；
详细成绩单；音频（`AudioContext` running、开门声 `played=1`、监听者跟随相机）。

## 验证边界（不是隐藏完成项）

- 内置 Browser 拿不到 PointerLock，全部走降级模式；按住类操作（按住 E 偷吃 / 按住 R 板书 / 按住左键拖视角）
  未在浏览器实测，由单测与无头仿真覆盖。
- 软件渲染下 FPS≈1，本轮**没有**性能结论。
- 未在浏览器里跑完整一局；胜率结论全部来自无头仿真，仿真替身不等于真人胜率，3000 / 6500 仍应由真人试玩复核。
- 4173 端口上跑的是本项目早先启动的 preview 进程（PID 8188）；它按磁盘当前 `dist/` 提供服务，
  所以本轮验收到的确实是新构建（本轮新起的 preview 被 vite 的 command-lock 拒绝，未强杀旧进程）。
- 归因用的临时扫描测试与 `<tmp>` 下的扫描产物**已删除**；仓库内无残留。

## v1.0.1 公开收尾（2026-12-09，5 项残留全部处置）

1. `slice-3b` 本地分支已删——实证它与 master 的 render-f 提交仅差 1 行脱敏文档，代码零损失。
2. README（玩法 / 键位 / 运行 / 测试 / 验证边界）+ MIT LICENSE（版权行不含真实身份）已补。
3. 文档里的本机项目路径与临时目录路径已全历史脱敏为 `<repo>` / `<tmp>` 并 force push。
4. 躺平余量：D51 扩样门固化（见上）。数值未动——没有真人数据就不拍脑袋改目标分。
5. `dist/` 已用 D49 之后的代码重建。
另：`backup/pre-public-scrub` 与 `refs/original/` 引用已删，本地只剩 master。

## 之后（v1.1+）

- 晚自习 / 微机室、无尽词条、本地成就、GLB 插槽。
- 真人试玩后再决定是否调 `feintProb` / `SUSPICION` / 开局烟雾节奏。

## 复现命令

```bash
cd '<repo>'  # 本仓库根目录
npm test
npm run build
npx vitest run tests/office.test.ts tests/special_tasks.test.ts tests/items_v1.test.ts
npx vitest run tests/matchsim.test.ts tests/teachersim.test.ts tests/calibrate-teacher.test.ts --silent=false
node scripts/gen-icons.mjs
npm run dev -- --host 127.0.0.1 --port 5173
npx vite preview --host 127.0.0.1 --port 4173
```
