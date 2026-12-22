# lceda-preflight — 嘉立创EDA 投板前工程体检与改版工具

> **参赛话题：`#嘉立创EDA AI生态热身赛`**
> 赛道：工具生态赛道（CLI / 脚本 / 转换器，按需接入模型）

`lceda-preflight` 以嘉立创EDA专业版的 `.eprj3` 文件夹工程和内置 `lceda-pro` CLI 为起点，在**不修改源工程**的前提下完成投板前体检，输出可追溯的检查报告；对需要换料/改版的工程，生成改版计划、在工程副本上执行并复验。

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

- **零依赖 Node.js CLI**：只需要 Node.js 22+，不需要 `npm install`。
- **离线体检**：直接读取 `.eprj3` 文件夹里的工程/原理图/PCB 源文件，只读不写。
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

# 运行全部测试案例（在仓库根目录执行）
node --test
```

> 说明：当前仓库处于开发初期，命令与规则会随提交逐步完善，以仓库内实际代码和 `--help` 输出为准。

## 测试案例（至少 3 个）

| 案例 | 输入 | 预期结果 |
| --- | --- | --- |
| case-01 合规工程 | 器件、引脚、导线、网络标识都正常的 `.eprj3` 示例工程 | 体检退出码 0，无 FAIL/WARN |
| case-02 缺陷工程 | 含位号重复、缺位号、缺立创编号、缺封装、器件越界、原理图与 PCB 位号不一致的示例工程 | 体检退出码 1，命中 B001/B002/B003/B004/P002/X001，报告逐条给出规则编号与证据路径 |
| case-03 异常输入 | 缺少 `.eprj3` 索引文件的目录 | 体检退出码 2，输出 `PROJECT_INDEX_MISSING`，不崩溃 |
| case-04 记录损坏 | 含非法记录行的 `.esch2` 工程 | 体检退出码 1，命中 S002 并给出文件与行号 |
| case-05 真实 EDA 工程 | 由嘉立创EDA专业版 4.1.128 通过 CLI 实际生成的 `.eprj3` 工程 | 能解析真实符号/引脚/导线/网络标签格式，连接性规则 W001–W004 全部通过，并命中 B004/P001/X001 |

（案例夹具位于 `test/fixtures/`，预期结果写在 `test/preflight.test.js` 与 `test/revise.test.js`，可用 `node --test` 一条命令复现；没有安装 `lceda-pro` CLI 时改版用例会自动跳过。）

当前共 19 条体检规则：工程结构 S001–S004、器件/BOM B001–B005、PCB P001–P004、一致性 X001–X002、原理图连接 W001–W004，完整清单见 `node bin/lceda-preflight.js rules`。

## 改版工作流说明

`revise` 命令的执行步骤：

1. 离线体检原工程并记录指纹；
2. 复制工程到副本目录（默认 `<工程名>-revised`），原工程只读不动；
3. 通过 `lceda-pro open --path <副本.eprj3> --headless true` 打开副本会话；
4. 通过 `SCH_SourcePrimitiveComponent.replace` 把指定位号替换为目标器件（支持立创编号或器件名）；
5. 对比替换前后的引脚坐标与引脚编号，生成引脚映射，判断引脚是否兼容；
6. 关闭会话后重新离线体检副本，输出改版前后的问题差异与器件属性变化。

已在本机用真实 EDA 工程验证：`R1` 从 `0603WAF1002T5E` 替换为 `C21190`（`0603WAF1001T5E`），2 个引脚映射兼容，原工程指纹不变。

## 项目演示视频

- 视频文件：[docs/demo.mp4](docs/demo.mp4)（约 58 秒，1280×720）
- 封面帧：[docs/demo-poster.jpg](docs/demo-poster.jpg)
- 视频简介（含参赛话题）：`#嘉立创EDA AI生态热身赛` lceda-preflight 投板前工程体检与改版工具——演示缺陷工程体检、真实嘉立创EDA工程解析、副本换料改版与复验，以及 `node --test` 全部通过。
- 视频内容全部来自真实命令输出，由 `demo/make-demo.mjs` 逐帧渲染并合成，可复现：`node demo/make-demo.mjs`（需要本机 Edge 与 ffmpeg，改版步骤需要 `lceda-pro` CLI）。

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

## 许可

MIT License，见 [LICENSE](LICENSE)。
