# 叠层与阻抗规划助手（lceda-preflight）

> **参赛话题：`#嘉立创EDA AI生态热身赛`**
> 赛道：**工具生态赛道**（形态：嘉立创EDA 专业版扩展 `.eext` + 零依赖 Node.js CLI）
> 对应官方参考方向：**开发一款叠层与阻抗规划助手，结合PCB工程及板厂工艺参数，辅助工程师规划板层结构和走线线宽**

[![演示视频封面](docs/demo-cover.png)](docs/demo.mp4)

**演示视频**：[`docs/demo.mp4`](docs/demo.mp4)（约 4 分 35 秒，本机嘉立创EDA V4.1.128 真机录制），严格按官方要求分三段：
1. **使用场景**：目标用户、使用场景、需要解决的问题（以及为什么不重复 EDA 自带阻抗计算器）；
2. **操作演示**：真实输入与可核验结果（副本写线宽后 84.7Ω→50Ω、改层到 4 层），并演示 **3 组条件变化**（切换嘉立创工艺规则来源、修改目标阻抗重算方案、收紧 15mil 工艺下限使 P04 由通过变不通过）与 **异常处理**（导入损坏工艺 JSON 弹出中文警告且不污染数据；CLI 无参考孤立铜层 P08=FAIL、超严工艺 P04/P09=FAIL、非法路径/JSON 退出码 2）；
3. **完成情况**：对照立项目标 G1–G8 逐项说明、现有限制 L1–L4（含 EDA API 介质写入实测限制）及复现方法。
> 视频卡片 HTML 与录制/合成脚本在 [`demo/`](demo/) 目录下（`record-eda-cdp.mjs`、`record-cli-part.mjs`、`assemble-video.mjs`），可复现。

本工具把 **当前 PCB 的真实叠层与走线**、**板厂（嘉立创）工艺参数** 和 **阻抗/线宽计算** 连成一条可闭环的链路：
在嘉立创EDA 专业版里一键读取工程真实叠层、全部走线（线宽、层、网络）与过孔，自动算出每条走线的阻抗、结合板厂工艺参数反算目标线宽与差分 w/s、推荐 4/6 层板层结构，并且**只在自动创建的「规划副本」上应用线宽/切换层数并立即复验**，全程不改动工程师的原 PCB。

- **不需要接入任何大模型即可完整使用**（纯本地计算核心 `core.js`，扩展面板与 CLI 共用同一份代码）。
- 扩展与离线 CLI 均已在本机 **嘉立创EDA专业版 V4.1.128** 实机运行验证（验证过程与数据见下文「本机真机实测」）。

---

## 1. 为什么不重复 EDA 自带功能？

嘉立创EDA 专业版已经内置「阻抗计算」「层压结构」入口（首页/工具菜单）以及 ERC/DRC/BOM 等能力。它们各自擅长什么、本工具补什么位：

| 能力 | 嘉立创EDA 内置 | 本工具（叠层与阻抗规划助手） |
| --- | --- | --- |
| ERC / DRC / BOM / 器件标准化 | 完整内置，直接负责 | **不重复**，不做这些检查 |
| 阻抗计算 / 层压结构入口 | 独立的**手输参数计算器**：手工选结构、填介质厚和 εr、填线宽算阻抗 | **自动读取当前 PCB 的真实叠层 + 全量走线**，不需要手抄参数 |
| 结合板厂工艺 | 内置了嘉立创工艺规则表（在 DRC 规则里），普通版无 DFM 工艺自查（`getDfmAvailability()` 返回 `available:false`） | **直接读取 EDA 内置的 6 套嘉立创官方工艺规则表**作为对账依据，自动按走线、过孔、建议线宽逐项对账 |
| 从规划到落地 | 计算结果需要人工去改走线、改层数 | 自动推荐 **板层结构方案**（2 层不合适时给 4 层叠层 + 对应线宽），并**在副本上自动写入建议线宽 / 切换铜层数，改完立刻重读复验阻抗变化**，原 PCB 保持不变 |

一句话：内置工具是“给你一把算阻抗的尺子”，本工具是“**直接量你这块板的每一块铜皮，对照板厂工艺告诉你板层怎么选、线宽改多少，并在副本上替你改好再验一遍**”。

---

## 2. 目标用户与使用场景

1. **要把 2 层板升级到 4 层控阻抗的硬件工程师 / 学生**：在 2 层 1.6mm 板上画 USB、以太网、50MHz 时钟时，不知道直接改线宽行不行、改 4 层后表层介质选多厚、线宽线距配多少。→ 用「板层规划」+「线宽规划」。
2. **打样前核对板厂工艺可行性的人**：不知道板上的细线、小孔、线距在自己选的板厂工艺下能不能做、会不会加钱。→ 用「工艺对账」，直接读取 EDA 内置嘉立创规则表（2 层板、多层板、单面板、高频板、铝基板、铜基板 6 套）对账。
3. **想快速改一版线宽对比效果，又怕改坏原图的人**：→ 用「在副本应用建议线宽并复验」，自动新建干净副本改线宽并给出改前/改后阻抗对照表。

---

## 3. 功能清单

### 3.1 EDA 扩展面板（4 个页签）

打开菜单：**高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**（需先打开一个 PCB 文档）。

| 页签 | 功能 | 可交互/可核验点 |
| --- | --- | --- |
| **板层规划** | 左侧展示当前真实叠层（各层名称、厚度、εr、铜厚）和当前生效的嘉立创工艺参数；根据目标单端阻抗（默认 50Ω）、目标差分阻抗（默认 90Ω）、目标板厚，生成 2 层 / 4 层 / 6 层候选叠层方案并排序，给出每层的材料厚度堆叠、反算出的单端线宽、差分 w/s、工艺结论与优缺点 | 修改目标阻抗/板厚/铜厚后**实时重新生成方案**；点「在副本应用 N 层并试算」在副本上切换铜层数并重新读取叠层 |
| **线宽规划** | 读取全部走线，按 `网络 + 层 + 线宽` 聚合分组，计算当前单端阻抗（微带/带状）与差分阻抗；自动识别 USB（90Ω 差分）、CAN（120Ω 差分）、以太网（100Ω 差分）、CLK（50Ω 单端/100Ω 差分）、RF 等网络；支持给任意网络手动设定目标（50/60 单端、90/100/120 差分、自定义） | 给出建议线宽（差分给 w/s）与工艺校验状态；点「只应用这组到副本」或「在副本应用建议线宽并复验」，自动复制原 PCB → 写 `lineWidth` → 重读复验 → 输出**改前线宽/改前 Ω / 改后线宽/改后 Ω 对照表**；点「PCB 中定位」跳转图元 |
| **工艺对账** | 直接调用 `pcb_Drc.getAllRuleConfigurations()` 读取 EDA 内置 6 套嘉立创工艺规则表，也可导入自定义工艺 JSON 或在左侧微调最小线宽、常规线宽、阻抗公差；执行 10 项对账（P01 铜层数、P02 板厚、P03 铜厚、P04 最小线宽、P05 最小过孔孔径、P06 孔环、P07 最小介质厚度、P08 参考平面/无参考走线异常、P09 建议线宽工艺可实现性、P10 过孔间距） | 切换工艺来源（2 层规则 min 0.127mm vs 多层规则 1oz 0.102mm）、切换铜厚档（0.5/1/2oz）、点击对账预设（如收紧到 15mil），结论和顶部药丸状态**立即变化**，每条问题可定位 |
| **规划报告** | 汇总当前叠层、板层规划候选、走线线宽与阻抗对照、工艺对账 10 项，生成 Markdown 报告 | 一键复制 Markdown / 下载 `.md` 文件 |

> 顶栏「铜厚档」下拉（1 oz / 0.5 oz / 2 oz）在选到多层板规则表（含 0.5/1/2oz 分档）时会按对应铜厚更新线宽下限。

### 3.2 离线 CLI（零依赖 Node.js）

与扩展**共用同一个计算核心文件** `extension/iframe/core.js`（Node 端通过 `src/plan/load-core.js` 用 `vm` 原样加载，不做任何补丁或副本），保证“离线测的”就是“EDA 里跑的”。

命令：
- `node bin/lceda-preflight.js plan <input.json 或案例目录> [--json] [--markdown] [--out 报告.md] [--strict]`
  - 默认输出中文可读摘要；`--json` 输出完整 JSON（含 `stackup` / `analysis` / `checks` / `baselineChecks` / `plans` / `markdown`）。
  - `--markdown` 只输出 Markdown 报告；`--out` 把 Markdown 写入文件。
  - 退出码：输入/JSON 错误 = **2**（stderr 输出中文原因）；结论 `FAIL` 时默认返回 **0**（方便只查看报告），加 `--strict` 后返回 **1**。
- 输入 JSON 字段：
  - `stackup`：直接给 EDA `getStackup()` 格式的层数组（支持 mil/mm 自动识别），或给 `stackupModel`；
  - `traces`：`[{ net, layerId, wRaw, x, y }]`（`wRaw` 单位跟随 `unit` 或按数值中位数自动判断 mil/mm）；
  - `vias`：`[{ holeDiameter, diameter, x, y, net }]`；
  - `targetSingleZ0`（默认 50）、`targetDiffZ0`（默认 90）、`overrides`（按网络覆盖目标，如 `{"RF_85":{"kind":"single","value":85}}`）；
  - `processBase`（可选板厂规则表覆盖对象）、`processOverrides`（工艺参数覆盖，如 `{"minTraceMm":0.381}`）。

---

## 4. 安装步骤

### 4.1 环境要求
- **仅用 EDA 扩展**：嘉立创EDA专业版（本机实测 **V4.1.128**），无需 Node、无需联网 API Key。
- **运行 CLI / 测试**：Node.js **22 及以上**（本机实测 v24.19.0），**零第三方依赖，不需要 `npm install`**。

### 4.2 下载与安装 EDA 扩展（约 30 秒）

1. 克隆仓库（或下载 ZIP）：
   ```bash
   git clone https://github.com/dodvac/lceda-preflight.git
   cd lceda-preflight
   ```
2. 打开嘉立创EDA专业版，进入菜单 **高级 → 扩展管理器(E)...**。
3. 在扩展管理器中点击 **导入扩展**，选择本仓库的 [`release/lceda-preflight-1.2.8.eext`](release/lceda-preflight-1.2.8.eext)，看到提示「扩展 叠层与阻抗规划 v1.2.8 更新成功！」后关闭扩展管理器。
4. 打开任意 PCB 工程（例如自带示例或本仓库测试用的电机驱动板），进入菜单 **高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**。
5. 首次读取会自动完成，左下角状态栏显示类似 `已读取 2 铜层 · 390 走线 · 136 过孔 · 工艺参数：JLCPCB Capability(Two Layers Board)`。

> 扩展 manifest（`extension/extension.json`）声明的入口：`openPreflightPanel` / `closePreflightPanel`；源码位于 `extension/`，本地可用 `powershell -ExecutionPolicy Bypass -File extension/pack.ps1` 重新打包。

### 4.3 CLI 安装（零依赖，克隆即用）

```bash
git clone https://github.com/dodvac/lceda-preflight.git
cd lceda-preflight
node bin/lceda-preflight.js version     # 输出 1.2.8
node bin/lceda-preflight.js help        # 查看全部命令
```

---

## 5. 可运行测试案例（3 个规划案例，覆盖正常 / 误规划 / 工艺变化与异常）

> 官方要求「至少 3 个可运行测试案例，写明安装步骤、运行命令和各案例预期结果，强调更换不同输入或条件时工具表现有何不同，正常情况和异常情况都能区分」。
> 下面 3 个案例都在 `cases/` 下，**既可以用单条命令运行，也可以一条命令跑完 3 个并自动断言预期值**。

### 5.0 一键运行全部案例与自动核对

```bash
# macOS / Linux / Windows PowerShell 均可（把 node 换成本机 node 路径即可）
node cases/run-cases.mjs
```

- **预期输出**：每个案例逐条打印 `[符合]` 断言明细，最后一行输出 `汇总：3/3 个案例与预期匹配，总体结果：全部通过`，进程退出码 **0**。
- 完整单元测试（31 项，含 `plan` 核心公式、嘉立创两种规则表结构解析、案例断言、CLI 退出码、原离线体检/改版等）：
  ```bash
  node --test          # 或 npm test，预期 tests 31 / pass 31 / fail 0
  ```

---

### 案例 1：4 层板 USB 差分 + 50MHz 时钟（正常规划合规案例 → 结论 OK）

- **目录**：`cases/case-1-4layer-usb/`（含 `input.json` 与预期断言 `expected.json`）
- **输入条件**：4 层板（Top / Inner1 / Inner2 / Bottom，表层介质约 0.2mm，FR4 εr≈4.2~4.5，总板厚约 1.54mm）；`CLK_50M` 走线宽 **13.366mil（0.3395mm）**；`USB_DP` / `USB_DM` 走线宽 **10mil**，铜厚 1oz，嘉立创 2 层/多层 1oz 工艺下限 0.127mm。
- **运行命令**：
  ```bash
  node bin/lceda-preflight.js plan cases/case-1-4layer-usb
  node bin/lceda-preflight.js plan cases/case-1-4layer-usb --markdown   # 查看完整 Markdown 规划报告
  node bin/lceda-preflight.js plan cases/case-1-4layer-usb --strict     # 预期退出码 0
  ```
- **预期结果**：

  | 检查项 | 预期值 |
  | --- | --- |
  | 退出码（默认 / `--strict`） | 均为 **0** |
  | 叠层识别 | **4 铜层**（layerId 1 / 15 / 16 / 2），总板厚约 **1.54 mm** |
  | `CLK_50M` | 单端 **50Ω 类**，实算 **z0 ≈ 50.0Ω**，状态 **OK**，建议线宽 **13.4 mil** |
  | `USB_DP` / `USB_DM` | 识别为 **差分 90Ω**（`kind=diff`），按参考间距 6mil 估算差分阻抗 **zDiff ≈ 91.14Ω**（目标 90Ω，偏差 +1.3% < ±10%），状态 **OK**；同时给出推荐差分对 **w = 10.2 mil / s = 6 mil**（工艺可行 `diffBest.status=OK`） |
  | 工艺对账 | P04 最小线宽 **OK**、P08 参考平面 **OK**、P09 建议线宽工艺可实现性 **OK**，`checks.status = OK`（0 失败 0 警告） |
  | 综合结论 | **`status = OK`**（应控分组 OK 3 / WARN 0 / FAIL 0） |
  | 板层规划候选 | 首个推荐方案为 `4 层 1.6mm（厚介质 0.21mm）`，单端 50Ω 线宽 **0.3586 mm (14.1 mil)**、差分 90Ω **10.6 / 6 mil**，方案状态 **OK** |

---

### 案例 2：2 层 1.6mm 板直接跑 USB 90Ω 差分（典型误规划 → 建议改 4 层，结论 FAIL）

- **目录**：`cases/case-2-2layer-mismatch/`
- **输入条件**：与案例 1 **走线完全相同的 10mil 线宽、同样的 USB_DP/DM 网络**，唯一变化是**把叠层换成普通 2 层 1.6mm 板**（顶层到参考面介质厚约 1.51mm）。
- **运行命令**：
  ```bash
  node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch
  node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch --strict   # 预期退出码 1（综合 FAIL）
  ```
- **预期结果**（与案例 1 对比，展示**叠层条件变化**带来的结论反转）：

  | 检查项 | 案例 1（4 层 0.2mm 介质） | 案例 2（2 层 1.51mm 介质） |
  | --- | --- | --- |
  | `USB_DP` / `USB_DM` 单端阻抗 `z0` | 59.3 Ω | **130.1 Ω**（> 120Ω，严重偏高） |
  | 差分阻抗估算 `zDiff`（@6mil 间距） | **91.14 Ω（达标）** | **146.83 Ω（目标 90Ω，偏差 +63%）→ FAIL** |
  | 应控分组状态 | OK | **FAIL**（`summary.fail = 2`） |
  | 是否仅靠加宽单线可行 | 10.2mil 即可 | 差分建议 w 高达 **1.172 mm（46.1 mil）**，若按单端 45Ω 反算更需约 **3.17 mm**，普通布局根本走不下 |
  | 板层规划给出的改板建议 | 4 层方案 OK | 明确推荐 **4 层方案**：`4 层 1.6mm（厚介质 0.21mm）` 单端 50Ω = **0.3586mm**、差分 w/s = **10.6 / 6 mil**，状态 **OK** |
  | 退出码 | 0（加 `--strict` 也为 0） | 默认 **0**（正常输出报告），加 `--strict` 为 **1** |

---

### 案例 3：收紧板厂最小线宽工艺 + 孤立无参考平面走线（工艺参数条件变化 + 异常输入 → 工艺对账 FAIL）

- **目录**：`cases/case-3-process-change/`
- **输入条件**：存在 `RF_85`（手动指定目标 **85Ω** 单端，原板 30mil 实算 94.5Ω，反算建议线宽 **1.006 mm**）和一条位于**上下均无介质参考面的孤立铜层（layerId=4）**上的时钟线 `CLK_ISO`；`processOverrides.minTraceMm` 被人为从嘉立创标准 **0.127mm 收紧到 1.5mm**。
- **运行命令**：
  ```bash
  node bin/lceda-preflight.js plan cases/case-3-process-change
  node bin/lceda-preflight.js plan cases/case-3-process-change --strict   # 预期退出码 1
  ```
- **预期结果**（同时验证**板厂工艺参数改变导致结论改变**与**无参考平面异常不被误判通过**）：

  | 检查项 | 未收紧工艺时（baselineChecks） | 收紧到 minTraceMm=1.5mm 后（checks） |
  | --- | --- | --- |
  | 生效的 `process.minTraceMm` | 0.127 mm | **1.5 mm** |
  | P09 建议线宽工艺可实现性 | **OK**（limit `≥ 0.127 mm`） | **FAIL**：`RF_85` 建议线宽 1.006mm < 1.5mm 工艺下限（`suggestStatus = FAIL`） |
  | P04 最小走线线宽对账 | OK | **FAIL**（板上最细 0.254mm < 1.5mm） |
  | P08 参考平面 / 叠层异常 | **FAIL**（不受工艺参数影响） | **FAIL**：`CLK_ISO` 在孤立铜层 `layerId=4` 上无介质参考面，`z0 = null`，组状态 **FAIL**（不会拿 0Ω 或假值糊弄过去） |
  | 板层规划候选 | — | 4 层方案在 1.5mm 超严下限下标为 **FAIL**（细线/介质厚方案不再盲目推荐） |
  | 综合结论与退出码 | — | `status = FAIL`，`checks.fail ≥ 2`；默认退出码 0，`--strict` 退出码 **1** |

---

### 5.4 异常输入（非法文件 / 非法 JSON）验证

```bash
node bin/lceda-preflight.js plan cases/not-exist-dir
node bin/lceda-preflight.js plan package.json
```

- 预期：**退出码均为 2**，stderr 输出中文原因（如 `[输入错误] PLAN_INPUT_NOT_FOUND ...` 或 `JSON 解析失败`），进程不会崩溃堆栈刷屏（JSON 解析错误只给清晰提示）。
- 若给**工程里没有参考平面的走线**或**低于板厂最小线宽的线宽**：分别触发 **P08 = FAIL** 和 **P04 / P09 = FAIL**（见单元测试 `test/plan.test.js` 第 11、12 项）。

---

## 6. 本机真机实测（嘉立创EDA V4.1.128，非模拟）

测试工程：本机嘉立创EDA「最近设计」中的真实电机驱动板工程 `四路TB6612电机`（原 PCB 为 `PCB1`，2 铜层，390 段走线，136 个过孔）。
操作方式：在本机 EDA 中真实导入 `release/lceda-preflight-1.2.8.eext`，从 **高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划** 打开面板，逐项点击面板按钮执行。

### 6.1 实测结果记录

| 步骤 | 真实输入/操作 | 可核验的实测结果 | 原板是否变化 |
| --- | --- | --- | --- |
| ① 读取真实叠层与工艺 | 打开面板 | 左栏显示 Top Layer 0.035mm、Dielectric1 **1.51mm (εr4.5)**、Bottom Layer 0.035mm，合计 **1.6mm**；顶栏自动列出 EDA 内置 **6 套嘉立创工艺表**并选中 `JLCPCB Capability(Two Layers Board)`，显示最小线宽 **0.127mm**、常规线宽 **0.254mm**、最小孔径 **0.3mm**；底部状态 `390 走线 · 136 过孔` | 否（只读） |
| ② 板层规划 | 默认目标单端 50Ω / 差分 90Ω | 生成 4 层候选方案并自动排序：首选 **4 层 0.21mm PP** → 单端 50Ω 需 **14.1mil (0.3586mm)**、90Ω 差分 **10.6/6mil**、状态 **OK**；超薄 0.10mm PP 方案线宽仅 5.8mil，被标为 **有条件可用（WARN）** | 否 |
| ③ 条件变化：工艺收紧 | 「工艺对账」页点击「收紧到 15mil (0.381mm)」 | P04 从 **通过（当前 0.254mm，要求 ≥0.127mm）** 变为 **不通过（当前 0.254mm，要求 ≥0.381mm）**，右上角药丸从「需确认」变为 **「有超工艺项」**；点「恢复所选来源默认」立即恢复 | 否 |
| ④ 副本写线宽并复验 | 给 `BO1` 手动指定 **50Ω**（当前有 40mil/20mil 两组）、给 `BO2` 指定 **60Ω**，点「在副本应用建议线宽并复验」 | 自动新建副本 `PCB1_1` 并写入建议宽度：`BO1 Top 40mil (84.7Ω) → 108.2mil (50.0Ω)`、`BO1 Top 20mil (108Ω) → 108.2mil (50.0Ω)`、`BO2 40/20mil (84.7/108Ω) → 81.4mil (60.0Ω)`。19 段目标线中 **17 段直接改写成功，2 段因相邻共线加宽被 EDA 自动合并且位置已被目标宽度覆盖（计为合并达标），未达标 0 段**，面板输出改前/改后对照表 | **原 PCB1 仍为 2 铜层、390 段走线，逐段线宽分布与改前完全一致（已核对 true）** |
| ⑤ 在副本应用 4 层 | 「板层规划」点「在副本应用 4 层并试算」 | 新建副本 `PCB1_2` 并执行 `setTheNumberOfCopperLayers(4)`，EDA 底部层标签由「顶层/底层」变为 **「顶层 / 内层1 / 内层2 / 底层」**；工具检测到 `getStackup()` 未返回新内层，自动补入已激活内层并按剩余板厚均摊给出 **估算介质 0.487mm（已明确标注“估算”）** 供试算，同时提示需到层管理核对介质 | **原 PCB1 仍为 2 铜层** |
| ⑥ 清理测试副本 | 关闭测试副本 | 全部测试副本删除后，工程内只剩 `PCB1`（2 铜层、390 段走线） | 已恢复干净 |

### 6.2 实机截图（仓库内可直接查看）

- [01 板层规划（原 2 层板自动读叠层 + 4 层方案推荐）](docs/screenshots/01-plan-2layer.png)
- [02 线宽规划（给 BO1/BO2 设置目标后的超差与建议）](docs/screenshots/02-width-before.png)
- [03 在副本写线宽并自动复验（改前/改后对照 50Ω/60Ω）](docs/screenshots/03-width-after-copy.png)
- [04 工艺对账（默认嘉立创规则表）](docs/screenshots/04-process-default.png)
- [05 工艺条件变化（收紧到 15mil 后 P04 判不通过）](docs/screenshots/05-process-strict15.png)
- [06 在副本应用 4 层并试算（内层补齐 + 估算介质提示）](docs/screenshots/06-four-layer-copy.png)
- [07 规划报告（Markdown 导出）](docs/screenshots/07-report.png)

演示视频：`docs/demo.mp4`（含使用场景、真实操作与条件变化/异常处理、完成情况与现有限制说明）。

---

## 7. 计算口径与工程边界（现有限制，如实说明）

1. **阻抗公式为工程近似式**：单端用 IPC-2141A 微带/带状线公式（阻焊不计入参考层，按有效介电常数修正），差分用奇模耦合近似。适用于**规划阶段选叠层、定线宽量级**，与板厂场求解器结果通常有 **±10% 量级**偏差；正式阻抗订单请以嘉立创阻抗计算/板厂阻抗报告为准。
2. **EDA 4.1.128 的叠层 API 限制（实测结论）**：
   - `setTheNumberOfCopperLayers(4)` 能把铜层数改为 4，`Inner1/Inner2` 也会激活，但 `getStackup()` **仍只返回原来的 Top/Dielectric/Bottom**，不返回内层之间的介质。本工具的处理是：补入已激活内层，保留原顶层真实介质，内层间介质按剩余板厚均摊**估算**并打上「估算」标签参与试算，同时在界面上明确提醒去 EDA 层管理核对。
   - **介质厚度写入 API 未开放**：实测 `overwriteCurrentPhysicalStackingConfiguration` / `savePhysicalStackingConfiguration` 均返回 `false`，`modifyLayer` 对介质厚度也返回 `false`（仅支持改铜层名称等属性）。因此「在副本应用 4 层」**只改铜层数，不改介质厚度**，面板会给出明确提示。
3. **副本写线宽只改线宽、不改线距**：差分网络建议的是 `(w, s)` 一对参数，副本应用时只写入线宽 `w`；差分间距 `s` 需要布线时按建议值配合（面板卡片上已注明）。另外，相邻共线的细线被加宽后可能被 EDA 自动合并为一个图元，工具会自动做「位置是否已被目标宽度覆盖」检测，把这部分如实统计为「合并达标」而不是误报失败。
4. **普通版 EDA 无 DFM 接口**：`getDfmAvailability()` 返回 `available:false / NOT_PRIVATE`，因此「工艺对账」是基于 EDA 内置嘉立创规则表（`getAllRuleConfigurations()`）和公开几何参数（线宽、孔径、孔环、板厚等）做的对账，不等同于板厂正式 CAM 审核。
5. **测试副本的生命周期**：每次点击「应用」都会基于**原 PCB 重新复制一个干净副本**（并删除本工具上一次创建的副本），保证每次演示可重复、不受上一次试改残留影响；测试完毕后用户可在左侧面板手动删除「规划副本」页签，原 PCB 从头到尾不会被写入。

---

## 8. 仓库结构

```text
extension/
  extension.json          # 嘉立创EDA 扩展清单（名称「叠层与阻抗规划」，版本 1.2.8）
  pack.ps1                # 打包脚本（生成标准 ZIP 结构的 .eext，正斜杠路径、无 BOM）
  dist/index.js           # 扩展入口：注册「高级 → 叠层与阻抗规划」菜单，打开/关闭面板 iframe
  iframe/
    core.js               # 唯一计算核心（叠层解析、微带/带状/差分阻抗、线宽反算、嘉立创规则表解析、工艺对账、板层方案、Markdown 报告）
    app.js                # 面板逻辑：读取真实 PCB/规则表、副本复制与写回、复验对照、工艺切换联动
    index.html / style.css# 面板界面
src/
  cli.js                  # CLI 入口（plan / check / workbench / revise / rules / version）
  plan/load-core.js       # Node 端用 vm 原样加载 extension/iframe/core.js
  plan/run-plan.js        # plan 子命令实现（JSON/Markdown 输出、--strict、退出码）
  ...                     # 附带的离线 .eprj3 体检与副本改版能力（补充能力，非主线）
cases/
  case-1-4layer-usb/      # 案例 1：正常 4 层控阻抗（OK）
  case-2-2layer-mismatch/ # 案例 2：2 层板误跑 USB（FAIL → 推荐 4 层）
  case-3-process-change/  # 案例 3：工艺下限收紧 + 无参考孤立层（工艺对账 FAIL）
  run-cases.mjs           # 一键执行 3 个案例并逐条断言预期
test/
  plan.test.js            # 核心计算 15 项测试（直接加载线上 core.js）
  cases.test.js           # 案例运行、--json/--markdown/--out、退出码 0/1/2、异常输入测试
docs/
  demo.mp4                # 演示视频
  screenshots/            # 本机 EDA 4.1.128 真机截图
release/
  lceda-preflight-1.2.8.eext  # 可直接导入嘉立创EDA 的成品扩展包
skills/lceda-preflight/SKILL.md # 供 AI Agent 调用的使用说明
ACCEPTANCE.md             # 目标验收表（对照立项目标逐项验收）
```

## 9. 许可证

MIT License。
