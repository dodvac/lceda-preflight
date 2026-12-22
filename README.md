# lceda-preflight — 嘉立创EDA 投板前工程体检与改版工具

> **参赛话题：`#嘉立创EDA AI生态热身赛`**
> 赛道：工具生态赛道（CLI / 脚本 / 转换器，按需接入模型）

`lceda-preflight` 以嘉立创EDA专业版的 `.eprj3` 文件夹工程和内置 `lceda-pro` CLI 为起点，在**不修改源工程**的前提下完成投板前体检，输出可追溯的检查报告；对需要换料/改版的工程，生成改版计划、在工程副本上执行并复验。

**推荐用法：直接作为嘉立创EDA专业版扩展（`.eext`）在 EDA 内部使用**——从 EDA 菜单打开「投板前体检」面板，读取当前打开工程的网表、图纸预览与 PCB 器件，显示规则证据与电气核算；点击规则证据或「定位」即可在真实原理图/PCB 中选中并定位高亮，面板自动收起。命令行与本地工作台仍然保留，用于离线批量体检、报告导出和脚本化改版。

## 要解决的问题

用嘉立创EDA画完板子、ERC/DRC 都显示通过，并不等于可以直接投板。实际打样前常见这些坑：

- 器件缺少立创编号或封装，BOM 导出来才发现买不到、贴不了；
- 原理图里存在悬空引脚、只连了一个引脚的网络、位号重复；
- PCB 上有器件跑到板框外，原理图与 PCB 的位号对不上；
- 换料改版靠手工：换一个器件要重新核对引脚、改网络、改封装、改 BOM，改完还没有回归验证；
- 检查结论没有证据链：说不清是哪条规则、哪个文件、哪个位号出了问题。

## 目标用户与使用场景

- 用嘉立创EDA专业版画板、准备打样的学生和个人硬件开发者；
- 需要把已有工程换料/改版的嵌入式工程师；
- 在本地或 CI 里对 `.eprj3` 工程做投板前门禁检查的团队。

## 工具形态

- **嘉立创EDA专业版扩展（`.eext`）**：在 EDA 内打开体检面板，直接读取当前工程，点击规则证据在原理图/PCB 中定位高亮。
- **零依赖 Node.js CLI**：只需要 Node.js 22+，不需要 `npm install`。
- **离线体检**：直接读取 `.eprj3` 文件夹里的工程/原理图/PCB 源文件，只读不写。
- **本地可视化工作台**：零依赖 HTTP 服务，浏览器中查看原理图/PCB 预览、规则证据定位、电气量化核算与副本改版。
- **电气量化核算**：基于连通性核算 LED 限流电阻电流与电阻功率余量（E001/E002），给出可执行的改版建议。
- **CLI 联动改版**：通过 `lceda-pro` CLI 在工程副本上执行改版并复验。
- **Agent 接入**：提供 Agent Skill 包装，可接入任意支持命令行执行的大模型/Agent 宿主。

## 安装

1. 安装 Node.js 22 或更高版本（本机验证版本：v24.19.0）。
2. 安装嘉立创EDA专业版 **4.1.70 及以上**（`lceda-pro` CLI 内置在客户端可执行文件中）。
3. 获取本仓库：

```bash
git clone https://github.com/dodvac/lceda-preflight.git
cd lceda-preflight
```

无需安装第三方依赖。

## 在嘉立创EDA 内使用（扩展，推荐）

扩展包位于 [release/lceda-preflight-1.0.6.eext](release/lceda-preflight-1.0.6.eext)，源码在 [extension/](extension/)。在嘉立创EDA专业版 **4.1.128** 实测通过。

### 安装

1. 打开嘉立创EDA专业版，点击顶部菜单 **高级 → 扩展管理器**；
2. 点击左下角 **导入**，选择 `release/lceda-preflight-1.0.6.eext`；
3. 提示「扩展 投板前体检 v1.0.6 更新成功！」即安装完成（无需重启）。

如需自行重新打包（`.eext` 是 ZIP，条目必须使用正斜杠）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File extension/pack.ps1
```

### 使用

1. 在嘉立创EDA中打开一个工程（建议同时打开一个原理图页）；
2. 点击顶部菜单 **高级 → 投板前体检 → 打开体检面板**；
3. 面板会自动读取当前工程的网表、当前图页 SVG 与 PCB 图元，显示：
   - 左侧：13 条体检规则与证据（B001–B005、W001/W003、X001/X002、P001/P002、E001/E002），多条目规则默认折叠；
   - 中间：**原理图**（EDA 导出 SVG，可缩放）、**PCB**（真实板框与器件位置）、**电气核算**（LED 限流电流与电阻功率余量）；
   - 右侧：检查器，显示选中器件属性、引脚网络、关联问题和定位按钮；
4. 点击任意规则证据，或右侧的「原理图中定位 / PCB 中定位」：
   - EDA 自动切换到对应原理图/PCB 文档，选中并定位高亮对应器件；
   - 面板自动收起，露出编辑器里的高亮结果；
   - 再次点击 **高级 → 投板前体检 → 打开体检面板** 可恢复面板（保留上次结果与选中状态）；
5. 面板顶部「重新体检」可重新读取当前工程；「关闭」会销毁面板，下次打开重新读取。

> 说明：4.1.128 的扩展 API 未提供 `openIFrameToPanel` 停靠接口，因此面板以 EDA 内部浮动窗口（1320×820）显示；定位后自动收起，避免遮挡原理图/PCB。

### 实机验证记录

- 环境：嘉立创EDA专业版 4.1.128（半离线），Windows 11；
- 真实工程 `四路TB6612电机.eprj3`（45 器件 / 41 网络）：
  - 面板正确解析网表并显示 45 个器件、41 个网络、EDA 导出的原理图 SVG、PCB 板框与 45 个器件位置；
  - 电气核算识别 `3V3 → R6(10kΩ) → LED4 → GND` 与 `5V → R1(10kΩ) → LED1 → GND`，核算电流分别为 **0.13mA**、**0.30mA**，命中 E001 低电流警告，并给出把 R6/R1 减小到约 320Ω/750Ω 的建议；
  - 一致性规则 X001/X002 与 PCB 几何规则 P001/P002 全部通过；
  - 点击 E001 的 LED4 证据后，EDA 自动切到原理图并高亮 LED4；PCB 中定位 LED4 同样选中并定位成功；
- 真实工程 `LedDemo-final/PreflightSample.eprj3`（2 器件 / 4 网络）：
  - 正确提示 R1/C1 在 PCB 中缺失（X001 FAIL）、PCB 未放置器件与板框（P001 WARN）、单引脚网络（W003 WARN）；
  - 点击 X001 的 R1 证据后，EDA 切到原理图并选中 R1（属性面板显示 `100Ω / C22775`）。

| 面板（规则 + 原理图预览 + 检查器） | 电气核算（真实 LED 回路） |
| --- | --- |
| ![扩展面板](docs/extension-panel.png) | ![扩展电气核算](docs/extension-electrical.png) |

| 原理图定位（面板自动收起后高亮 LED4） | PCB 预览与选中器件 |
| --- | --- |
| ![原理图定位](docs/extension-locate.png) | ![PCB 预览](docs/extension-pcb.png) |

| PCB 中定位 LED4 | |
| --- | --- |
| ![PCB 定位](docs/extension-pcb-locate.png) | |

## 运行

```bash
# 查看帮助
node bin/lceda-preflight.js --help

# 体检一个 .eprj3 工程（人类可读报告）
node bin/lceda-preflight.js check <工程目录>

# 体检并输出 JSON 报告
node bin/lceda-preflight.js check <工程目录> --json

# 改版：在工程副本上用 lceda-pro CLI 替换器件并复验（原工程保持不变）
node bin/lceda-preflight.js revise <工程目录> --ref R1 --to C21190 --out <副本目录>

# 启动可视化工作台（默认自动打开浏览器；可一次传入多个工程切换查看）
node bin/lceda-preflight.js workbench test/fixtures/case-05-real-eda/PreflightSample test/fixtures/case-06-led-overcurrent/Board test/fixtures/case-02-defects/Board

# 只启动服务、不自动打开浏览器（用于远程/无头环境）
node bin/lceda-preflight.js workbench test/fixtures/case-06-led-overcurrent/Board --port 4180 --no-open

# 运行全部测试案例（在仓库根目录执行）
node --test
```

> 说明：当前仓库处于开发初期，命令与规则会随提交逐步完善，以仓库内实际代码和 `--help` 输出为准。

## 可视化工作台

```bash
node bin/lceda-preflight.js workbench <工程目录> [更多工程...] [--port 4173] [--no-open] [--strict]
```

启动后终端会打印本地地址（默认 `http://127.0.0.1:4173/`，端口被占用时自动换下一个），浏览器打开即可看到：

- **工程概览**：体检结论、失败/警告/通过规则数、解析统计与工程指纹（SHA-256）；
- **原理图预览**：按真实 `.esch2` 坐标绘制器件、符号引脚、导线、网络标签与网络标识，按网络着色；点击器件查看引脚/网络/关联问题，点击导线或标签查看网络成员；
- **PCB 预览**：绘制板框与器件，板框外器件（如 P002 命中的 X9）用红色虚线标记并吸附到板边；
- **规则定位**：21 条规则按 FAIL/WARN/PASS 排序，点击任意证据条目自动切到对应视图并选中相关器件；
- **电气核算**：展示 LED 限流电流公式、电流/功率仪表条、安全区与改版建议（如 `100Ω → 30mA 超限，建议 ≥200Ω / 1kΩ`）；
- **改版工作台**：在右侧选择位号与目标料，点击按钮在工程副本上通过 `lceda-pro` CLI 执行替换，并展示引脚映射、改版前后状态、问题差异与原工程只读校验；
- **报告导出**：一键下载当前工程的 JSON / Markdown 体检报告。

| 原理图与规则定位 | 电气量化核算 |
| --- | --- |
| ![原理图预览](docs/workbench-schematic.png) | ![电气核算](docs/workbench-electrical.png) |

| PCB 越界定位 | 副本改版复验 |
| --- | --- |
| ![PCB 预览](docs/workbench-pcb.png) | ![改版结果](docs/workbench-revise.png) |

## 测试案例（至少 3 个）

| 案例 | 输入 | 预期结果 |
| --- | --- | --- |
| case-01 合规工程 | 器件、引脚、导线、网络标识都正常的 `.eprj3` 示例工程 | 体检退出码 0，无 FAIL/WARN |
| case-02 缺陷工程 | 含位号重复、缺位号、缺立创编号、缺封装、器件越界、原理图与 PCB 位号不一致的示例工程 | 体检退出码 1，命中 B001/B002/B003/B004/P002/X001，报告逐条给出规则编号与证据路径 |
| case-03 异常输入 | 缺少 `.eprj3` 索引文件的目录 | 体检退出码 2，输出 `PROJECT_INDEX_MISSING`，不崩溃 |
| case-04 记录损坏 | 含非法记录行的 `.esch2` 工程 | 体检退出码 1，命中 S002 并给出文件与行号 |
| case-05 真实 EDA 工程 | 由嘉立创EDA专业版 4.1.128 通过 CLI 实际生成的 `.eprj3` 工程 | 能解析真实符号/引脚/导线/网络标签格式，连接性规则 W001–W004 全部通过，并命中 B004/P001/X001 |
| case-06 LED 过流工程 | 5V 经 R1=100Ω 驱动红色 LED1 的 `.eprj3` 示例工程 | 体检退出码 1，命中 E001（30mA > 20mA）与 E002（R1 功耗 90mW 占 0603 额定 100mW 的 90%），`electrical.leds` 给出完整核算结果 |

（案例夹具位于 `test/fixtures/`，预期结果写在 `test/preflight.test.js`、`test/revise.test.js` 与 `test/workbench.test.js`，可用 `node --test` 一条命令复现；没有安装 `lceda-pro` CLI 时改版用例会自动跳过。）

当前共 21 条体检规则：工程结构 S001–S004、器件/BOM B001–B005、PCB P001–P004、一致性 X001–X002、原理图连接 W001–W004、电气核算 E001–E002，完整清单见 `node bin/lceda-preflight.js rules`。

## 改版工作流说明

`revise` 命令的执行步骤：

1. 离线体检原工程并记录指纹；
2. 复制工程到副本目录（默认 `<工程名>-revised`），原工程只读不动；
3. 通过 `lceda-pro open --path <副本.eprj3> --headless true` 打开副本会话；
4. 通过 `SCH_SourcePrimitiveComponent.replace` 把指定位号替换为目标器件（支持立创编号或器件名）；
5. 对比替换前后的引脚坐标与引脚编号，生成引脚映射，判断引脚是否兼容；
6. 关闭会话后重新离线体检副本，输出改版前后的问题差异与器件属性变化。

已在本机用真实 EDA 工程验证：`R1` 从 `0603WAF1002T5E` 替换为 `C21190`（`0603WAF1001T5E`），2 个引脚映射兼容，原工程指纹不变。同样的流程也可以在工作台右侧「改版工作台」中点击执行，结果直接显示在页面上（见上方截图）。

## 电气量化核算（E001 / E002）

参考投板前验收工具“不只检查连通、还要核算工况”的思路，在连通性分析之上增加两项量化检查：

- **E001 LED 限流核算**：从原理图连通关系识别 `电源 → 限流电阻 → LED → 地` 回路，按网络名推断电源电压、按 LED 颜色/器件名估算正向压降，计算 `I = (Vs - Vf) / R`；超过 20mA 判 FAIL，低于 0.5mA 判 WARN，LED 直接跨电源与地判 FAIL（缺少限流电阻）。
- **E002 电阻功率核算**：按 `P = I²R`（串联限流电阻）或 `P = V²/R`（电源对地直通电阻）计算功耗，并按封装推断额定功率（0603=0.1W、0805=0.125W、1206=0.25W 等）；超过额定判 FAIL，超过额定 50% 判 WARN。

以 `case-06-led-overcurrent` 为例：5V 经 `R1=100Ω` 驱动红色 LED1，核算电流 `(5-2)/100 = 30mA`（E001 FAIL），`R1` 功耗 `0.03²×100 = 90mW`，占 0603 额定 100mW 的 90%（E002 WARN）；工作台给出建议：电阻提高到 ≥200Ω（按 15mA），常见取 1kΩ 时电流约 3mA。

## 项目演示视频

- 视频文件：[docs/demo.mp4](docs/demo.mp4)（约 68 秒，1280×720）
- 封面帧：[docs/demo-poster.jpg](docs/demo-poster.jpg)
- 视频简介（含参赛话题）：`#嘉立创EDA AI生态热身赛` lceda-preflight 投板前工程体检与改版工具——演示缺陷工程体检、真实嘉立创EDA工程解析、副本换料改版与复验、可视化工作台（原理图/PCB/电气核算/页面内改版），以及 `node --test` 全部通过。
- 视频内容全部来自真实命令输出与工作台截图，由 `demo/make-demo.mjs` 逐帧渲染并合成，可复现：`node demo/make-demo.mjs`（需要本机 Edge 与 ffmpeg，改版步骤需要 `lceda-pro` CLI）。

## 模型接入与兼容性

- Agent Skill：[skills/lceda-preflight/SKILL.md](skills/lceda-preflight/SKILL.md)
- 实测运行记录：[docs/model-compat.md](docs/model-compat.md)（已实测 DeepSeek-V4.1-Flash-1214，四条样例全部通过；其他厂商按同一版本、同一组样例验证后可补充记录）

## 立项目标与验收表

见 [ACCEPTANCE.md](ACCEPTANCE.md)。

## 开发记录

- 2026-12-22：项目初始化，建立仓库、中文 README 与目标验收表。
- 2026-12-22：升级到嘉立创EDA专业版 4.1.128，打通 `lceda-pro` CLI；实现 `.eprj3` 只读解析、19 条体检规则、报告与退出码。
- 2026-12-22：接入真实 EDA 工程格式（符号引脚、导线、网络标签、网络标识），新增真实工程夹具与测试。
- 2026-12-22：实现 `revise` 改版工作流（副本 + CLI 替换 + 引脚映射 + 复验对比）。
- 2026-12-22：补充 Agent Skill、模型兼容运行记录与演示视频（`docs/demo.mp4`）。
- 2026-12-22：新增本地可视化工作台（原理图/PCB 预览、规则定位、报告导出、页面内副本改版）与电气量化核算 E001/E002（LED 限流/电阻功率），补充 case-06 夹具、工作台测试与界面截图，演示视频加入工作台场景。

## 许可

MIT License，见 [LICENSE](LICENSE)。
