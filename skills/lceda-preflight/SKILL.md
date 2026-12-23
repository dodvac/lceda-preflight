---
name: lceda-preflight
description: "嘉立创EDA 叠层与阻抗规划：读取 PCB 真实叠层与走线，按板厂工艺反算阻抗、给线宽建议并做工艺对账；同源 CLI 支持 .eprj3 只读体检与副本改版。"
---

# lceda-preflight 使用说明（给 AI Agent）

两种入口，按用户当前场景选：

- 用户在嘉立创EDA专业版里画板、问「要不要控阻抗 / 这条线多宽 / 能不能按嘉立创工艺做」→ 用**扩展**；
- 用户给一个 `.eprj3` 工程目录、要求批量体检 / 出报告 / 换料改版 → 用 **CLI**。

## 一、EDA 扩展：叠层与阻抗规划

安装：`release/lceda-preflight-1.1.2.eext` → EDA 顶部 **高级 → 扩展管理器 → 导入**。
使用：**高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**（需要先打开 PCB 文档）。

面板三页，回答三类问题：

1. **叠层剖面**：真实层数、每层材料/厚度/εr/铜厚、成品板厚，以及叠层建议（例如 2 层板控 50Ω 线宽要到 2.7mm，建议改 4 层）。
2. **阻抗规划**：按网络名识别 USB（DP/DM）、CAN（H/L）、以太网、CLK、RF 等应控阻抗信号，给出实际线宽、实际单端阻抗、目标阻抗、偏差与建议线宽；下方「全部走线分组」列出每条网络在各层的线宽与阻抗；「线宽反算器」可指定目标阻抗 + 层 + 微带/带状，反算线宽。
3. **工艺对账**：最小线宽、最小过孔孔径、孔环、板厚档位、铜厚、介质厚度、过孔间距、阻抗可行性与建议线宽可实现性，逐项给出「当前值 vs 嘉立创工艺要求」。

点击任一卡片/表格行/工艺项的「PCB 中定位」，EDA 会自动切到 PCB 并缩放定位，面板自动收起。

**口径要如实转述给用户**：阻抗是 IPC-2141A 近似式（±10% 量级），只用于线宽规划；正式控阻抗要下单时走板厂阻抗服务。普通版 EDA 没有 DFM（`getDfmAvailability()` 返回 `available:false`），工艺对账用的是嘉立创公开工艺能力常数。

扩展源码在 `extension/`：

- `iframe/core.js` 计算核心（叠层归一、阻抗公式、网络识别、工艺对账），也是测试加载的那份；
- `iframe/app.js` 面板逻辑（读 `pcb_Layer.getStackup()`、`pcb_PrimitiveLine.getAll()`、`pcb_PrimitiveVia.getAll()` 并渲染）；
- 重新打包：`powershell -NoProfile -ExecutionPolicy Bypass -File extension/pack.ps1`。

## 二、CLI：离线体检与改版

1. 确认 Node.js 可用：`node --version`（需要 22+）。
2. 需要改版时确认 `lceda-pro` CLI 可用：`lceda-pro doctor` 返回 `ok:true`；没有编辑器窗口时用 `lceda-pro open --path <工程> --headless true` 建会话。

```bash
node bin/lceda-preflight.js check <工程目录> --json --out reports/check.json
node bin/lceda-preflight.js rules
node bin/lceda-preflight.js workbench <工程目录> --port 4173
node bin/lceda-preflight.js revise <工程目录> --ref R1 --to C21190 --out <副本目录> --json
```

退出码：0=通过，1=存在 FAIL（`--strict` 下 WARN 也算），2=输入异常。

## 边界

- 不要直接编辑 `.eprj3` 源文件（编辑器双向同步，直接改会冲突）；改版必须通过 CLI 或官方接口。
- 不要修改用户原始工程；所有写操作只在显式指定的副本上进行。
- 不要把近似阻抗值说成板厂保证值；也不要声称绕过了 DFM 私有化限制。
- 报告与面板里的证据（网络名、层、线宽、坐标、工艺数值）必须来自真实读取，不得编造。
