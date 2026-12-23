---
name: lceda-preflight
description: "嘉立创EDA 叠层与阻抗规划助手：结合当前 PCB 真实叠层与 EDA 内置嘉立创工艺规则表，规划板层结构（2/4/6 层方案）与走线线宽（单端/差分阻抗、目标反算、副本写回复验）；零依赖 CLI 支持 plan 子命令离线规划与 3 个案例验证。"
---

# lceda-preflight（叠层与阻抗规划助手）使用说明（给 AI Agent）

赛事话题：`#嘉立创EDA AI生态热身赛`（工具生态赛道）。

## 何时使用哪个入口

- 用户正在嘉立创EDA专业版里看 PCB，问「这块板要不要控阻抗 / 2 层改 4 层怎么配 / 线宽改成多少 / 在副本上帮我改一版」→ **EDA 扩展（`.eext`）**。
- 用户要离线跑脚本、批量验证叠层与线宽规划、跑验收案例，或无法打开 EDA GUI → **CLI `plan`**（零依赖、无需 API Key）。

## 一、EDA 扩展（主入口）

- 成品包：`release/lceda-preflight-1.2.8.eext`（manifest `extension/extension.json` 版本 1.2.8）。
- 安装：EDA 菜单 **高级 → 扩展管理器(E)... → 导入**，选择该 `.eext` 文件；看到 `扩展 叠层与阻抗规划 v1.2.8 更新成功！` 后关闭扩展管理器。
- 打开：**高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**（必须先打开一个 PCB 文档）。
- 重新打包：`powershell -ExecutionPolicy Bypass -File extension/pack.ps1`（注意每次改完内容重新导入前，要把 `extension/extension.json` 的 `version` 递增，因为 EDA 会长期锁定已导入的 `.eext` 文件句柄）。

面板 4 个页签：

1. **板层规划**：真实叠层剖面（层名/厚度/εr/铜厚）+ 左栏当前生效嘉立创工艺参数（来源可选 EDA 内置 6 套规则表之一）+ 按单端（默认 50Ω）/差分（默认 90Ω）/板厚生成的 2/4/6 层候选方案卡片。按钮「在副本应用 N 层并试算」会在新建干净副本上 `setTheNumberOfCopperLayers(N)` 并重读试算。
2. **线宽规划**：按 `网络+层+线宽` 分组显示实算阻抗（微带/带状单端、差分按参考间距估算）、目标阻抗、偏差状态（±10% 公差，±20% 内 WARN）、建议线宽（差分给 w/s）与工艺校验。可给任意网络用顶部下拉 + 预设（50Ω 单端/60Ω 单端/90Ω 差分/100Ω 差分/120Ω 差分/不控阻抗）设定目标。
   - 写回按钮：「在副本应用建议线宽并复验」/ 每组卡片「只应用这组到副本」。**写操作只发生在副本 PCB 上**；每次都会从原 PCB 重新复制干净副本，完成后自动重读并输出改前/改后对照表。
   - 注意两个真实 EDA 行为：
     - 相邻同宽共线段被加宽后会被 EDA 自动合并，工具已内置「合并覆盖检测」把这部分记为“合并达标”；
     - 差分只写线宽 `w` 不改间距 `s`，需要提醒用户布线时配合 `s`。
3. **工艺对账**：10 项 P01–P10 对账（铜层数、板厚、铜厚、最小线宽、孔径、孔环、介质厚、参考平面异常 P08、建议线宽可实现性 P09、过孔间距）。条件变化演示：点「收紧到 15mil (0.381mm)」可立即看到 P04 从通过变为不通过；或切换顶部工艺来源下拉（2 层规则 min 0.127mm / 多层规则 1oz min 0.102mm）。
4. **规划报告**：生成 Markdown，可复制或下载。

## 二、CLI `plan`（离线，零依赖）

```bash
node bin/lceda-preflight.js plan <input.json 或案例目录> [--json] [--markdown] [--out 报告.md] [--strict]
node cases/run-cases.mjs    # 一键跑 3 个案例并核对预期（预期 3/3 通过）
node --test                 # 全量 31 项单测
```

输入 JSON 关键字段：`stackup`（EDA `getStackup()` 数组，支持 mil/mm 自动换算）、`traces`（`{net, layerId, wRaw, x, y}`）、`vias`（`{holeDiameter, diameter, x, y, net}`）、`targetSingleZ0` / `targetDiffZ0` / `overrides`（按网络覆盖目标）/ `processOverrides`（如 `{"minTraceMm":0.381}` 工艺覆盖）。

退出码：0 正常输出（即使结论 FAIL，未加 `--strict` 也为 0）；加 `--strict` 且结论 FAIL 时为 1；输入文件不存在 / JSON 非法 / 缺少叠层时为 2（stderr 中文原因）。

## 三、必须如实转述给用户的口径与限制

1. 阻抗用 IPC-2141A 与奇模耦合近似（±10% 量级），是**规划参考**，正式阻抗订单以板厂阻抗报告为准。
2. EDA 4.1.128 中 `setTheNumberOfCopperLayers` 后 `getStackup()` 不刷新内层介质，且介质厚度无法通过 API 写入；扩展对内层介质按剩余板厚均摊**估算**（明确标注「估算」）用于试算，下板前必须让用户在 EDA「层管理」里按推荐介质厚度核对。
3. 普通版 EDA 没有 DFM（`getDfmAvailability()` 为 false），工艺对账用的是 EDA 内置嘉立创规则表与几何参数对账，不等同板厂正式 CAM 审核。
4. 不要修改用户原 PCB；所有线宽/层数写入都只通过扩展的副本流程进行。

## 四、核心代码位置

- `extension/iframe/core.js`：唯一计算核心（浏览器 `window.LcedaPlanCore`，Node 端经 `src/plan/load-core.js` 用 `vm` 加载同一文件）。
- `extension/iframe/app.js`：EDA API 调用、副本创建与写回复验、事件与渲染。
- `src/plan/run-plan.js`：CLI `plan` 实现。
- `ACCEPTANCE.md`：目标验收表（含立项目标、现有限制与复现步骤）。
