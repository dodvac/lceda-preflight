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

- 成品包：`release/lceda-preflight-1.3.1.eext`（manifest `extension/extension.json` 版本 1.3.1）。
- 安装：EDA 菜单 **高级 → 扩展管理器(E)... → 导入**，选择该 `.eext` 文件；看到 `扩展 叠层与阻抗规划 v1.3.1 导入成功！`（或更新成功）后关闭扩展管理器。
  - **注意工作区隔离**：嘉立创EDA「全在线 / 半离线 / 离线」工作区的扩展列表互相独立！若用户菜单里找不到插件，先看他顶栏显示哪个工作区模式，需在**当前工作区模式**的扩展管理器里再导入一次 `.eext`（本工具已在桌面客户端「全在线」工作区的在线工程实测）。
- 打开：**高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**（必须先打开一个 PCB 文档）。
- 重新打包：`powershell -ExecutionPolicy Bypass -File extension/pack.ps1`（每次重新导入前递增 `version`；另注意不要用 PowerShell 5 的 `Set-Content -Encoding UTF8` 改写 JSON/JS 源码，会写入 BOM 导致 EDA 解析 JSON 失败）。

面板 5 个页签：

1. **板层规划**：真实叠层剖面 + 左栏当前生效嘉立创工艺参数 + 顶部 **2/4/6 层方案横向对比表**（每层最优 + 不同 PP 介质厚度代表共最多 9 行，附 `compareStackupOptions` 本地决策结论如「4 层够用不上 6 层」）+ 下方候选方案卡片。「查看 N 层」切换下方候选层数；「副本试 N 层 / 在副本应用 N 层并试算」在干净副本上 `setTheNumberOfCopperLayers(N)`。
2. **线宽规划**：按 `网络+层+线宽` 分组显示实算阻抗、目标、偏差、建议线宽与工艺校验。
   - **一键写入导线/差分规则**（v1.3.1 新增）：
     - 流程：`planRuleGeneration` 合并相同线宽 → `buildEdaRulePayload` 生成规则与网络绑定 → 先快照 `getCurrentRuleConfiguration().config` 和 `getNetRules()` → `overwriteCurrentRuleConfiguration(payload.config)`（**注意必须传 `.config` 内部对象，传 `{name, config}` 外层对象会返回 false**）→ `overwriteNetRules(payload.netRules)`（**必须传完整 netRules 数组**，`setNetRuler` 会删掉未包含的 netClass！）→ 读回核对数值与绑定。
     - 单位与校验：规则数值单位跟随 `getCurrentRuleConfiguration()` 当前 `unit`（mil 或 mm）；新增规则一律 `isSetDefault: false`（EDA `setDesignRulers` 强制每类规则唯一默认项，否则整个写入返回 false）。
     - 安全：只改规则不改走线；只写当前会话内存（EDA 标未保存），工具**不自动 Ctrl+S 保存云端工程**；用户可点「还原写入前规则」恢复或自行保存。
     - 差分限制：公开 `overwriteNetRules` 不改 `NetDifferentials`（差分对→差分规则绑定），故差分线宽 w 同时经 Track 规则绑定正负网络立即生效，w/s 写入 `Physics['Differential Pair']` 列表；间距 s 要按默认规则检查可勾「同时更新默认差分规则」。
   - **在副本应用线宽并复验**：线宽图元写回只在自动副本进行；差分副本只写 `w` 不改间距 `s`；相邻共线合并由工具检测记为“合并达标”。
3. **工艺对账**：10 项 P01–P10 对账；点「收紧到 15mil (0.381mm)」演示条件变化。
4. **规划报告**：含 2/4/6 横向对比小节的 Markdown，可复制或下载（CLI `plan` 报告同步包含）。
5. **AI 助手**（可选，默认关闭）：未填 Key 时纯本地零联网、全部功能完整可用。填 OpenAI 兼容 `Base URL` / `API Key` / `Model` 存 `localStorage` 后可：① 自然语言解析为白名单动作（`validateActions` 校验后才由本地执行，模型不直接给线宽数值）；② AI 解读本地 Markdown 报告。模型仅做意图解析与解释。

## 二、CLI `plan`（离线，零依赖）

```bash
node bin/lceda-preflight.js plan <input.json 或案例目录> [--json] [--markdown] [--out 报告.md] [--strict]
node cases/run-cases.mjs    # 一键跑 3 个案例并核对预期（预期 3/3 通过）
node --test                 # 全量 38 项单测
```

输入 JSON 关键字段：`stackup`（EDA `getStackup()` 数组，支持 mil/mm 自动换算）、`traces`（`{net, layerId, wRaw, x, y}`）、`vias`（`{holeDiameter, diameter, x, y, net}`）、`targetSingleZ0` / `targetDiffZ0` / `overrides`（按网络覆盖目标）/ `processOverrides`（如 `{"minTraceMm":0.381}` 工艺覆盖）。

退出码：0 正常输出（即使结论 FAIL，未加 `--strict` 也为 0）；加 `--strict` 且结论 FAIL 时为 1；输入文件不存在 / JSON 非法 / 缺少叠层时为 2（stderr 中文原因）。

## 三、必须如实转述给用户的口径与限制

1. 阻抗用 IPC-2141A 与奇模耦合近似（±10% 量级），是**规划参考**，正式阻抗订单以板厂阻抗报告为准。
2. EDA 4.1.128 中 `setTheNumberOfCopperLayers` 后 `getStackup()` 不刷新内层介质，且介质厚度无法通过 API 写入；扩展对内层介质按剩余板厚均摊**估算**（明确标注「估算」）用于试算，下板前必须让用户在 EDA「层管理」里按推荐介质厚度核对。
3. 普通版 EDA 没有 DFM（`getDfmAvailability()` 为 false），工艺对账用的是 EDA 内置嘉立创规则表与几何参数对账，不等同板厂正式 CAM 审核。
4. 不要修改用户原 PCB 走线；所有线宽/层数图元写入都只通过扩展的副本流程进行（规则写入虽作用于当前规则表，但只改规则不改走线，且写前自动备份、可一键还原）。

## 四、核心代码位置

- `extension/iframe/core.js`：唯一计算核心（浏览器 `window.LcedaPlanCore`，Node 端经 `src/plan/load-core.js` 用 `vm` 加载同一文件），含 `compareStackupOptions`、`planRuleGeneration`、`buildEdaRulePayload`。
- `extension/iframe/ai.js`：可选 AI 模块（`window.LcedaPlanAI`），含 `validateActions`、`chatCompletion`、`buildCommandPrompt`、`buildExplainPrompt`。
- `extension/iframe/app.js`：EDA API 调用、副本创建与写回复验、规则写入/还原、AI 动作执行与渲染。
- `src/plan/run-plan.js`：CLI `plan` 实现。
- `ACCEPTANCE.md`：目标验收表（含立项目标、现有限制与复现步骤）。
