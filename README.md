# lceda-preflight — 嘉立创EDA 叠层与阻抗规划助手

> **参赛话题：`#嘉立创EDA AI生态热身赛`**
> 赛道：工具生态赛道（EDA 插件 / CLI / 脚本）
> 对应官方参考方向：**叠层与阻抗规划助手——结合 PCB 工程及板厂工艺参数，辅助工程师规划板层结构和走线线宽**

本仓库的主交付是嘉立创EDA专业版扩展 `.eext`「**叠层与阻抗规划**」：在 EDA 里直接读取当前 PCB 的**真实叠层**（层数、材料、介质厚度、εr、铜厚）、**每条走线的线宽**和**每个过孔的孔径/孔环**，按板厂工艺能力反算走线阻抗、给出建议线宽、逐项做工艺对账，并可一键定位到具体走线/过孔。

仓库另外保留了同源的离线工具链（零依赖 Node.js CLI + 本地可视化工作台 + 副本改版流程），用于在 CI 或批量场景对 `.eprj3` 工程做投板前门禁检查。

## 为什么做这个（以及为什么不重复 EDA 自带能力）

嘉立创EDA 专业版自己已经做得很好、而且不该被重复的部分，本工具一律不碰：

| 能力 | 谁负责 |
| --- | --- |
| ERC 电气规则检查、DRC 设计规则检查 | 嘉立创EDA 内置 |
| BOM 导出、器件标准化、封装库匹配 | 嘉立创EDA 内置 |
| **叠层 → 阻抗 → 线宽规划，并与板厂工艺能力对账** | **本工具** |

关键事实（本机 4.1.128 实测）：`eda.pcb_Dfm.getDfmAvailability()` 返回 `{ available: false, reason: "NOT_PRIVATE" }`，`getDfmRules()` 直接报「DFM 仅在私有化构建可用」。也就是说**普通版 EDA 没有板厂工艺自查能力**，也没有把「当前真实叠层 + 当前真实线宽」换算成阻抗并给出可加工线宽的工具。这正是本扩展补位的地方。

投板前真正容易翻车的，是这些算术问题：

- 2 层板 1.6mm 介质上画 10mil 走线，实际单端阻抗约 **130Ω**，却按「USB 差分 90Ω」在用；
- 想控 50Ω，在 2 层板上线宽要做到 **2.7mm**，画完才发现根本布不下，应该改 4 层；
- 为了凑阻抗把线宽算到 0.07mm，**低于板厂 0.09mm 的加工极限**，下单才知道做不了；
- 过孔用 0.2mm 孔径、孔环 0.1mm，超出常规工艺档，打样被板厂打回或加价。

这些问题 EDA 的 ERC/DRC 不会报，因为它们不是电气错误，而是**叠层/工艺/阻抗的耦合问题**。

## 目标用户与场景

- 用嘉立创EDA画板、准备打样，涉及 USB / CAN / 以太网 / 时钟 / 射频等需要控阻抗信号的学生与硬件工程师；
- 要在 2 层与 4 层之间做叠层选型、需要知道「50Ω 到底要多宽」的人；
- 下单前想确认「这套设计能不能按嘉立创标准工艺做出来」的人。

## 工具形态

- **嘉立创EDA专业版扩展（`.eext`，主交付）**：EDA 内浮动面板，读真实叠层与图元，算阻抗、给线宽、对账工艺、定位图元。
- **零依赖 Node.js CLI**：`node bin/lceda-preflight.js`，对 `.eprj3` 工程做离线只读检查与报告导出。
- **本地可视化工作台**：零依赖 HTTP 服务，浏览器查看原理图/PCB 预览、规则证据、电气核算与副本改版。
- **Agent Skill**：`skills/lceda-preflight/SKILL.md`，可接入任意支持命令行的 Agent 宿主。

## 安装

1. Node.js 22+（本机验证 v24.19.0）；仅用扩展时不需要 Node。
2. 嘉立创EDA专业版 **4.1.70 及以上**（本机验证 **4.1.128**）。

```bash
git clone https://github.com/dodvac/lceda-preflight.git
cd lceda-preflight
```

无需 `npm install`。

## 在嘉立创EDA 内使用（扩展，主交付）

扩展包：[release/lceda-preflight-1.1.4.eext](release/lceda-preflight-1.1.4.eext)，源码：[extension/](extension/)。

### 安装

1. 打开嘉立创EDA专业版，点击顶部菜单 **高级 → 扩展管理器**；
2. 点左下角 **导入**，选择 `release/lceda-preflight-1.1.4.eext`；
3. 提示「扩展 叠层与阻抗规划 v1.1.4 更新成功！」即安装完成（无需重启）。

自行重新打包（`.eext` 是 ZIP，条目必须用正斜杠、`extension.json` 不能带 BOM）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File extension/pack.ps1
```

### 使用

1. 在嘉立创EDA中打开一个 PCB 文档；
2. 点击顶部菜单 **高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**；
3. 面板自动读取当前 PCB，分三页展示：

| 页签 | 内容 |
| --- | --- |
| **叠层剖面** | 按真实叠层画出剖面图（铜层/介质/阻焊），标注每层厚度、铜厚 oz、εr；下方给叠层数据表与规划建议（如「2 层板控 50Ω 需 2.7mm 线宽，建议改 4 层 SIG-GND-PWR-SIG」） |
| **阻抗规划** | 按网络名识别应控阻抗信号（USB DP/DM、CAN H/L、以太网、CLK、RF 等），逐条给出：所在层与结构、实际线宽、实际单端阻抗、目标阻抗、偏差、**建议线宽**、该宽度走线条数；下方列出全部走线分组（网络/层/线宽/单端阻抗/条数），并带**线宽反算器**（输入目标阻抗 + 层 + 微带/带状，直接算需要多宽） |
| **工艺对账** | 用嘉立创公开工艺能力逐项对账：板层数、成品板厚档位、铜厚、最小线宽、最小过孔孔径、过孔孔环、最小介质厚度、过孔间距、阻抗控制可行性、建议线宽可实现性；每条给出「当前值 vs 要求值」和结论 |

4. 点击任一阻抗卡片、走线分组行或工艺项里的「PCB 中定位」：EDA 自动切到 PCB 并缩放到该图元，**面板自动收起**；从 **高级 → 叠层与阻抗规划** 可再次打开（保留上次结果）。
5. 面板顶部「重新规划」重新读取；「关闭」销毁面板。

> 4.1.128 的扩展 API 没有 `openIFrameToPanel` 停靠接口，面板以 EDA 内部浮动窗口（1320×820）显示，定位后自动收起避免遮挡。

### 实机验证记录（嘉立创EDA专业版 4.1.128，Windows 11）

真实工程 `四路TB6612电机.eprj2`（2 层板，390 条走线、136 个过孔）：

- **叠层读取**：`getStackup()` → Top Layer 0.035mm(1oz) / Dielectric1 **1.51mm、FR4、εr=4.5** / Bottom Layer 0.035mm，合计 **1.6mm**，与 `getTheNumberOfCopperLayers()`=2 一致；
- **阻抗核算**：40mil 走线 → **84.7Ω**，20mil → **108Ω**（顶层微带线，h=1.51mm、εr=4.5、t=0.035mm）；
- **线宽反算**：顶层微带线做到 **50Ω 需要 108.2mil / 2.748mm**，与 1.6mm FR4 的经典结果一致；
- **工艺对账**：最小线宽 0.254mm（10mil）通过；最小孔径 **0.305mm** 通过；最小孔环 **0.152mm** 通过；过孔最小边缘间距 **0.004mm** 判「需确认」——一对过孔的孔环几乎相切，属于板厂要确认的项；
- **DFM 现状**：`getDfmAvailability()` → `{available:false, reason:"NOT_PRIVATE"}`，面板顶部如实说明「普通版没有板厂 DFM，本页按公开工艺能力对账」。

| 叠层剖面 | 阻抗规划 |
| --- | --- |
| ![叠层剖面](docs/plan-stackup.png) | ![阻抗规划](docs/plan-impedance.png) |

| 工艺对账 | 定位（面板收起后在 PCB 中定位到走线区域） |
| --- | --- |
| ![工艺对账](docs/plan-process.png) | ![定位](docs/plan-locate.png) |

## 计算方法与口径

- **叠层归一化**：`getStackup()` 的厚度按整体数量级自动识别 mil / mm / µm（本机返回 mil），统一换算成 mm；材料名含 copper/铜 或出现在走线图层中的层判为铜层，阻焊/丝印单独标记、不参与「参考面介质」计算。
- **结构判定**：走线层只有一侧相邻介质 → 微带线；上下都有参考面 → 带状线（板厂双面板只有一种结构，4 层以上按内层判定）。
- **阻抗公式**：微带线 `Z0 = 87/√(εr+1.41) · ln(5.98h/(0.8w+t))`，带状线 `Z0 = 60/√εr · ln(4b/(0.67πw(0.8+t/w)))`（IPC-2141A 近似式，w/h 比值与铜厚 t 都参与计算）。
- **线宽反算**：在公式有效区间内对线宽做二分搜索，取使 Z0 等于目标值的宽度，并给出该宽度是否落在板厂极限线宽/标准线宽档内。
- **网络识别**：按网络名匹配 USB（DP/DM、D+/D-）、CAN（H/L）、RS485、以太网（TX/RX±、MDI）、LVDS、时钟（CLK/SCK/MCLK）、射频（RF/ANT）；差分网络按「目标差分阻抗的一半」作为单端目标（USB2 90Ω→45Ω、CAN 120Ω→60Ω、以太网 100Ω→50Ω）。
- **工艺能力**：极限线宽 0.09mm、标准线宽 0.15mm、最小孔径 0.30mm（高级 0.20mm）、孔环 ≥0.15mm 建议 / 0.13mm 极限、最小介质 0.10mm、板厚档位 0.4–3.2mm（1.6mm 为标准档）。
- **边界**：这是**规划用近似计算**（±10% 量级），不含铜箔粗糙度、阻焊厚度、蚀刻偏差与玻璃布效应；要做正式阻抗控制，请在线宽定稿后走板厂阻抗服务，以阻抗报告为准。

## 运行（离线 CLI / 工作台 / 改版）

```bash
node bin/lceda-preflight.js --help
node bin/lceda-preflight.js check <工程目录>              # 人类可读报告
node bin/lceda-preflight.js check <工程目录> --json       # JSON 报告
node bin/lceda-preflight.js rules                        # 规则清单
node bin/lceda-preflight.js revise <工程目录> --ref R1 --to C21190 --out <副本目录>
node bin/lceda-preflight.js workbench <工程目录> [更多工程...] --port 4173
node --test                                              # 全部测试
```

退出码：`0` 通过、`1` 存在 FAIL（`--strict` 下 WARN 也算）、`2` 输入异常。

离线 CLI 覆盖工程结构 S001–S004、器件/BOM B001–B005、PCB P001–P004、一致性 X001–X002、原理图连接 W001–W004、电气核算 E001–E002 共 21 条规则，用于 CI 门禁与批量工程；与 EDA 内置 ERC/DRC 的分工是：**EDA 管内的事务，CLI 只做离线可复现的门禁与报告**。

## 可视化工作台

```bash
node bin/lceda-preflight.js workbench test/fixtures/case-05-real-eda/PreflightSample --port 4173
```

浏览器中可见工程概览、原理图/PCB 预览、规则证据定位、电气核算（LED 限流/电阻功率）与页面内副本改版、JSON/Markdown 报告导出。

| 原理图与规则定位 | 电气量化核算 |
| --- | --- |
| ![原理图预览](docs/workbench-schematic.png) | ![电气核算](docs/workbench-electrical.png) |

## 测试案例（可运行、可复现）

| 测试文件 | 案例 | 验证内容 |
| --- | --- | --- |
| `test/plan.test.js` | 叠层与阻抗核心（7 项） | 真实 2 层叠层归一出 2 铜层/1.6mm/顶层微带 h=1.51mm；3mm 微带线 45–50Ω；2 层 50Ω 线宽 ≈2.7mm、4 层（h=0.2mm）≈0.34mm；带状线结构判定；USB/CAN/CLK/RF 网络识别；走线分组聚合；细线/小孔径/孔环不足/无参考平面的工艺判定 |
| `test/preflight.test.js` | case-01~06 | 合规工程、缺陷工程、缺索引、记录损坏、真实 EDA 工程、LED 过流工程的报告与退出码 |
| `test/revise.test.js` | 副本改版 | 在副本上替换 R1 并复验，原工程哈希不变（无 `lceda-pro` CLI 时自动跳过） |
| `test/workbench.test.js` | 工作台接口 | 状态、报告导出与改版参数校验 |

`test/plan.test.js` 通过 `vm` 直接加载扩展里真正运行的 `extension/iframe/core.js`，**测的就是线上逻辑**，不是另写一份副本。

```bash
node --test        # 17 项测试，16 通过 / 1 跳过（改版需 lceda-pro CLI）
```

## 目录结构

```
extension/           嘉立创EDA 扩展源码
  extension.json     扩展清单（菜单、入口、版本）
  dist/index.js      EDA 扩展入口（打开/关闭面板）
  iframe/index.html  面板页面
  iframe/app.js      面板逻辑（读叠层/走线/过孔、渲染、定位）
  iframe/core.js     计算核心（叠层归一、阻抗公式、网络识别、工艺对账）
  iframe/style.css   深色面板样式
  pack.ps1           打包 .eext
src/                 离线 CLI：解析、规则、电气核算、报告、工作台
test/                测试与夹具
docs/                截图、演示视频、模型兼容记录
release/             打包好的 .eext
```

## 项目演示视频

- [docs/demo.mp4](docs/demo.mp4)（约 56 秒，1280×720），封面 [docs/demo-poster.jpg](docs/demo-poster.jpg)
- 结构：叠层剖面 → 阻抗规划与线宽反算 → 工艺对账 → 定位图元 → 离线 CLI/工作台/测试；素材来自实机面板截图与真实命令输出，由 `demo/make-demo.mjs` 逐帧渲染合成，可复现：`node demo/make-demo.mjs`

## 模型接入与兼容性

- Agent Skill：[skills/lceda-preflight/SKILL.md](skills/lceda-preflight/SKILL.md)
- 实测记录：[docs/model-compat.md](docs/model-compat.md)

## 立项目标与验收表

见 [ACCEPTANCE.md](ACCEPTANCE.md)。

## 开发记录

- 2026-12-22：项目初始化，建立仓库、中文 README 与目标验收表。
- 2026-12-22：升级到嘉立创EDA专业版 4.1.128，打通 `lceda-pro` CLI；实现 `.eprj3` 只读解析、体检规则、报告与退出码。
- 2026-12-22：接入真实 EDA 工程格式，新增真实工程夹具与测试；实现 `revise` 改版工作流与可视化工作台、电气量化核算 E001/E002。
- 2026-12-22：**方向对齐赛事官方参考方向**——扩展从「投板前体检」重做为「叠层与阻抗规划」：读真实叠层、按 IPC-2141A 算走线阻抗、按板厂工艺能力反算并校验线宽、逐项工艺对账、定位图元；新增 `extension/iframe/core.js` 计算核心与 `test/plan.test.js` 7 项测试；README/验收表同步改写。
- 2026-12-23：按新方向重录演示视频（叠层剖面/阻抗规划/工艺对账/定位 + CLI/工作台），发布扩展 1.1.4。

## 许可

MIT License，见 [LICENSE](LICENSE)。
