---
name: lceda-preflight
description: "嘉立创EDA 叠层与阻抗规划助手：结合当前 PCB 真实叠层与 EDA 内置嘉立创工艺规则表，规划板层结构（2/4/6 层横向对比）与走线线宽，支持一键写入/还原 EDA 导线与差分规则、副本写线宽复验及可选 AI 助手；零依赖 CLI plan 离线规划与 3 个案例验证。"
---

# lceda-preflight（叠层与阻抗规划助手）使用说明（给 AI Agent）

赛事话题：`#嘉立创EDA AI生态热身赛`（工具生态赛道）。

## 何时使用哪个入口

- 用户正在嘉立创EDA专业版里看 PCB，问「这块板要不要控阻抗 / 2 层改 4 层怎么配 / 线宽改成多少 / 在副本上帮我改一版」→ **EDA 扩展（`.eext`）**。
- 用户要离线跑脚本、批量验证叠层与线宽规划、跑验收案例，或无法打开 EDA GUI → **CLI `plan`**（零依赖、无需 API Key）。

## 一、EDA 扩展（主入口）

- 成品包：`release/lceda-preflight-1.4.8.eext`（manifest `extension/extension.json` 版本 1.4.8）。
- 安装：EDA 菜单 **高级 → 扩展管理器(E)... → 导入**，选择该 `.eext` 文件；看到 `扩展 叠层与阻抗规划 v1.4.8 更新成功！`（或导入成功）后关闭扩展管理器。
  - **注意工作区隔离**：嘉立创EDA「全在线 / 半离线 / 离线」工作区的扩展列表互相独立！若用户菜单里找不到插件，先看他顶栏显示哪个工作区模式，需在**当前工作区模式**的扩展管理器里再导入一次 `.eext`（本工具 v1.4.8 已在桌面客户端「全在线」工作区的在线工程 `STM32电赛单片机开发板` 做真机实测）。
  - **注意扩展管理器页签**：脚本/自动化导入前要先把扩展管理器切到「已安装」页签，否则向 `input[type=file]` 塞文件可能不触发导入。
- 打开：**高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**（必须先打开一个 PCB 文档）。
- 重新打包：`powershell -ExecutionPolicy Bypass -File extension/pack.ps1`（每次重新导入前递增 `version`；另注意不要用 PowerShell 5 的 `Set-Content -Encoding UTF8` 改写 JSON/JS 源码，会写入 BOM 导致 EDA 解析 JSON 失败）。

面板 6 个页签：

1. **板层规划**：首屏有「新手三步上手（选工艺 → 选叠层 → 配线宽）」可折叠卡片与「当前建议下一步」快捷按钮；真实叠层剖面 + 左栏当前生效嘉立创工艺参数（含最小线宽/最小间距/最小孔径）+ **2/4/6 层方案横向对比表**（最多 9 行全显无内滚动条，附 `compareStackupOptions` 本地决策结论如「4 层够用不上 6 层」）。改 `pfLayers`/`pfSingle`/`pfDiff`/`pfBoard` 即改即重算（范围校验失败中文警告并恢复原值）；`boardMm` 非 1.6mm 时真实调整候选介质厚度。重渲染保持各滚动区 `scrollTop`。「副本试 N 层 / 在副本应用 N 层」在规划副本上切铜层后自动切到板层规划页。
2. **线宽规划**：按 `网络+层+线宽` 分组显示实算阻抗、目标、偏差、建议线宽与工艺校验。电源网络（`GND`/`3V3`/`USB+5V` 等）自动排除不误判差分；下拉选择网络记忆保持（点预设不会跳回第一个网络），支持自定义目标（单端 20~150Ω、差分 50~200Ω）与一键清空目标；手动目标按 `origPcbUuid` 持久化到 `localStorage`（键 `lceda-plan-targets-v1`），关面板重开自动恢复。
   - **定位到 PCB 与悬浮返回**：卡片「PCB 中定位」匹配 `S.traces` 的 `primitiveId` → `pcb_SelectControl.doSelectPrimitives(ids)` 选中 + `dmt_EditorControl.zoomToSelectedPrimitives()` 缩放 → 隐藏面板并在 `window.top.document.body` 挂 `#lceda-plan-return-fab` 绿色悬浮返回按钮（点击 `sys_IFrame.showIFrame('lceda-plan-panel')` 并自动移除）。
   - **一键写入导线/差分规则**：
     - 流程：`planRuleGeneration` 合并相同线宽 → `buildEdaRulePayload` 生成规则与网络绑定 → 先快照 `getCurrentRuleConfiguration().config` 和 `getNetRules()`（同时记录 `pcbUuid`/`pcbName`，规则卡片与还原只在对应文档生效，跨文档还原先 `openDocument` 切回）→ `overwriteCurrentRuleConfiguration(payload.config)`（**必须传 `.config` 内部对象，传 `{name, config}` 外层对象会返回 false**）→ `overwriteNetRules(payload.netRules)`（**必须传完整 netRules 数组**，只改要改的 Track，其余规则保留）→ 读回核对数值与绑定生成 `data-ok="1"` 表。
     - 单位与校验：规则数值单位跟随当前配置 `unit`（mil 或 mm）；新增规则一律 `isSetDefault: false`（EDA 强制每类规则恰好 1 个默认项）。
     - 安全：只改规则不改走线；不自动 Ctrl+S 保存云端工程；用户可点「还原写入前规则」100% 还原到快照。
     - 差分限制：`overwriteNetRules` 不改 `NetDifferentials`（差分对→差分规则绑定），故差分线宽 w 同时经 Track 规则绑定正负网络立即生效，w/s 写入 `Physics['Differential Pair']` 列表；可勾「同时更新默认差分规则」。
   - **在副本应用线宽并复验（复用副本）**：`ensureCopy(false)` 若当前已有本工具副本且仍存在则**直接复用**（实现先切 4 层再在同一个 4 层副本上改线宽，不会重建回 2 层）；新副本用 `copyPcb(origUuid)` 创建（**严禁传第二参数 `boardName`**——该参数是 EDA「Board 板组名」不是 PCB 名，传中文名会触发「复制图页需要保存后进行」弹窗且 Promise 悬挂/返回 undefined），然后 `openDocument`/`readDocument` 就绪后再 `modifyPcbName` 改名为 `原名_规划副本`（未打开文档改名会静默返回 false）。`dismissCopySavePrompt` 会自动点击该原生弹窗的【否】（绝不点【是】），删除旧副本与删除当前副本均有超时竞速与回查。顶部常驻黄色副本条（`#topBackOrigBtn` 切回原板 / `#topDelCopyBtn` 删除副本回原板）。
3. **工艺对账**：10 项 P01–P10 对账；点「收紧到 15mil (0.381mm)」演示条件变化（P04 变不通过）；左栏微调支持合法范围校验、「恢复默认」一键复位 `S.procOverride`，导入 JSON 时无有效字段或损坏 JSON **不清空原有 `S.procOverride`** 并给纯中文警告；有微调时顶栏下拉标「（已叠加微调）」、左栏标「自定义覆盖 N 项生效中」。
   - 板厂工艺解析（`parseJlcRuleConfig`）：6 套嘉立创表线宽键兼容 `copperThickness1oz` 与 `trackWidth`；差分间距兼容官方少写 f 的 `differentailPairSpacingMin`；支持 `unit:'mil'` 的 `form.data` 换算与 `Safe Spacing` 下三角间距矩阵（`pickSafeSpacingGap`）。
4. **规划报告**：含 2/4/6 横向对比小节的 Markdown，可复制或下载。复制优先在用户点击手势内同步 `execCommand('copy')`（兼容 iframe 权限限制），失败降级 Clipboard API，再失败自动全选报告全文引导 Ctrl+C；复制/下载均同步写顶部横幅与 `#stageFoot` 状态行。
5. **AI 助手**（可选，默认未启用）：未填 Key 时徽标 `未启用`、纯本地零联网、全部功能完整可用。点「测试连接」成功后**自动 `AI.saveSettings` 启用**（徽标变 `已启用`）。自然语言指令经 `validateActions` 白名单校验后本地执行，模型不直接给线宽数值；执行后自动跳到结果页签并显示 `aiResultBanner`，AI 日志气泡带 `[data-ai-jump]`「查看结果」按钮支持双向跳转。
6. **板子体检**（v1.4.8 新增，**只读**）：查「控阻抗线正下方有没有连续参考平面」，9 项 `G01`–`G09`，全部由 `core.boardAudit()` 本地判定。读的是 `pcb_PrimitivePour.getAll()`（覆铜的网络/层/填充方式/优先级/`preserveSilos`/`lineWidth`）与 `pcb_Drc.getRealTimeDrcStatus()`，**只读不写**。每项带「会影响什么」与「PCB 中定位」（按层选中该层全部控阻抗走线并缩放）。
   - **口径**：间距/短路/线宽/未连接属于嘉立创 DRC 职责，本工具**刻意不重复检测**，`G08` 只提示 DRC 开关状态。
   - **不做的事**：覆铜多边形在 EDA 里是**局部坐标**，无法与走线全局坐标可靠对齐，因此**不算覆盖率百分比、不算缺口面积、不算阻抗偏移量**。`zoomToSelectedPrimitives()` 返回的 bbox 也不可靠（实测 4 块覆铜给出两两相同的过大框），不要拿它当图元包围盒。

## 二、CLI `plan`（离线，零依赖）

```bash
node bin/lceda-preflight.js plan <input.json 或案例目录> [--json] [--markdown] [--out 报告.md] [--strict]
node cases/run-cases.mjs    # 一键跑 3 个案例并核对预期（预期 3/3 通过）
node --test                 # 全量 44 项单测
```

输入 JSON 关键字段：`stackup`（EDA `getStackup()` 数组，支持 mil/mm 自动换算）、`traces`（`{net, layerId, wRaw, x, y}`）、`vias`（`{holeDiameter, diameter, x, y, net}`）、`targetSingleZ0` / `targetDiffZ0` / `overrides`（按网络覆盖目标）/ `processOverrides`（如 `{"minTraceMm":0.381}` 工艺覆盖）。

退出码：0 正常输出（即使结论 FAIL，未加 `--strict` 也为 0）；加 `--strict` 且结论 FAIL 时为 1；输入文件不存在 / JSON 非法 / 缺少叠层时为 2（stderr 中文原因）。

## 三、必须如实转述给用户的口径与限制

1. 阻抗用 IPC-2141A 与奇模耦合近似（±10% 量级），是**规划参考**，正式阻抗订单以板厂阻抗报告为准。
2. EDA 4.1.128 中 `setTheNumberOfCopperLayers` 后 `getStackup()` 不刷新内层介质，且介质厚度无法通过 API 写入；扩展对内层介质按剩余板厚均摊**估算**（明确标注「估算」）用于试算，下板前必须让用户在 EDA「层管理」里按推荐介质厚度核对。
3. 普通版 EDA 没有 DFM（`getDfmAvailability()` 为 false），工艺对账用的是 EDA 内置嘉立创规则表与几何参数对账，不等同板厂正式 CAM 审核。
4. 不要修改用户原 PCB 走线；所有线宽/层数图元写入都只通过扩展的副本流程进行（规则写入虽作用于当前规则表，但只改规则不改走线，且写前自动备份、可一键还原）。
5. **绝不替用户 Ctrl+S 保存原在线工程**：遇到 EDA 原生「复制图页需要保存后进行」确认弹窗时只自动点【否】，绝不点【是】；若因此取消复制，如实提示用户自己决定是否先保存。AI 测试连接与 AI 指令联动测试若未使用真实付费模型 Key，应如实说明（本次验收使用本地 OpenAI 兼容模拟服务测协议与跳转）。

## 五、非主线功能说明

CLI 中遗留的早期 `check`/`workbench`/`revise`（离线 `.eprj3` 体检/定点改版）不属于本赛事「叠层与阻抗规划助手」方向主线，不要向用户主推；主线统一围绕 `plan` 与 EDA 扩展面板。

## 四、核心代码位置

- `extension/iframe/core.js`：唯一计算核心（浏览器 `window.LcedaPlanCore`，Node 端经 `src/plan/load-core.js` 用 `vm` 加载同一文件），含 `compareStackupOptions`、`planRuleGeneration`、`buildEdaRulePayload`。
- `extension/iframe/ai.js`：可选 AI 模块（`window.LcedaPlanAI`），含 `validateActions`、`chatCompletion`、`buildCommandPrompt`、`buildExplainPrompt`。
- `extension/iframe/app.js`：EDA API 调用、副本创建与写回复验、规则写入/还原、AI 动作执行与渲染。
- `src/plan/run-plan.js`：CLI `plan` 实现。
- `ACCEPTANCE.md`：目标验收表（含立项目标、现有限制与复现步骤）。
