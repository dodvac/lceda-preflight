# 模型接入与兼容性运行记录

> 赛事话题：`#嘉立创EDA AI生态热身赛`
> 说明：本作品属于工具生态赛道，模型接入为可选项。仓库提供 [Agent Skill](../skills/lceda-preflight/SKILL.md) 包装，任意支持执行命令行的模型/Agent 宿主都可以按同一流程调用本工具。下面的记录按赛事要求“同一作品版本 + 同一组测试样例”实测填写，未实测的厂商不写入。

## 实测记录

### 厂商：DeepSeek

| 项目 | 内容 |
| --- | --- |
| 模型名称与版本 | DeepSeek-V4.1-Flash-1214 |
| 接入方式 | Agent 宿主（Trae CN）执行仓库内 Agent Skill 与命令行 |
| 作品版本 | v0.2.0（可视化工作台 + 电气量化核算版本，`package.json` / `--help` 版本号一致） |
| 操作系统 | Windows 11 x64 |
| 运行环境 | Node.js v24.19.0；嘉立创EDA专业版 4.1.128（`lceda-pro` CLI）；Git Bash（`D:\Git\cmd\git.exe`） |
| 测试时间 | 2026-12-22 |

#### 测试样例 1：缺陷工程体检

- 输入：`test/fixtures/case-02-defects/Board`
- 运行命令：

```bash
node bin/lceda-preflight.js check test/fixtures/case-02-defects/Board --json
```

- 预期结果：退出码 1；报告 `summary.status = FAIL`；命中规则 `B001、B002、B003、B004、P002、X001`。
- 实测结果：退出码 1，`summary.status = FAIL`，失败 5 项、警告 6 项，命中上述全部规则（由 `test/preflight.test.js` 的 case-02 用例断言）。
- 结论：通过。

#### 测试样例 2：真实嘉立创EDA工程体检

- 输入：`test/fixtures/case-05-real-eda/PreflightSample`（由嘉立创EDA专业版 4.1.128 通过 CLI 实际生成的 `.eprj3` 工程）
- 运行命令：

```bash
node bin/lceda-preflight.js check test/fixtures/case-05-real-eda/PreflightSample --json
```

- 预期结果：退出码 1；能解析真实符号/引脚/导线/网络标签格式；连接性规则 `W001–W004` 全部 PASS；命中 `B004、P001、X001`。
- 实测结果：退出码 1，`schematicPages=2`、`schematicComponents=2`、`schematicNets>=2`，`W001–W004` 无 finding，命中 `B004、P001、X001`（由 `test/preflight.test.js` 的 case-05 用例断言）。
- 结论：通过。

#### 测试样例 3：工程副本换料改版

- 输入：`test/fixtures/case-05-real-eda/PreflightSample`，位号 `R1`，目标料 `C21190`（`0603WAF1001T5E`）
- 运行命令：

```bash
node bin/lceda-preflight.js revise test/fixtures/case-05-real-eda/PreflightSample --ref R1 --to C21190 --out <副本目录> --json
```

- 预期结果：退出码 0；`original.unchanged = true`；`plan.pinCompatible = true`；`plan.pinMapping` 含 2 个引脚；`target.name = 0603WAF1001T5E`、`target.lcsc = C21190`；副本内 `R1` 已替换。
- 实测结果：退出码 0；原工程指纹前后一致（未修改）；引脚 1/2 均映射成功；副本 `sch/Schematic1/P1.esch2` 中器件已变为 `0603WAF1001T5E.1`（由 `test/revise.test.js` 断言）。
- 结论：通过。

#### 测试样例 4：全部自动化测试

- 运行命令：

```bash
node --test
```

- 预期结果：全部通过（没有 `lceda-pro` CLI 时改版用例自动跳过）。
- 实测结果：10 项通过、0 项失败（含 6 个体检案例、只读校验、严格模式、改版用例、工作台接口测试）。
- 结论：通过。

#### 测试样例 5：LED 过流量化核算

- 输入：`test/fixtures/case-06-led-overcurrent/Board`
- 运行命令：

```bash
node bin/lceda-preflight.js check test/fixtures/case-06-led-overcurrent/Board --json
```

- 预期结果：退出码 1；命中 `E001`（LED1 电流 30mA > 20mA）与 `E002`（R1 功耗 90mW 占 0603 额定 100mW 的 90%）；`electrical.leds[0]` 含 `currentMa=30`、`powerMw=90`。
- 实测结果：退出码 1，命中 E001/E002，`electrical.leds[0]` 字段与预期一致（由 `test/preflight.test.js` 的 case-06 用例断言）。
- 结论：通过。

#### 测试样例 6：可视化工作台服务

- 运行命令：

```bash
node bin/lceda-preflight.js workbench test/fixtures/case-05-real-eda/PreflightSample test/fixtures/case-06-led-overcurrent/Board --port 4180
```

- 预期结果：终端打印 `http://127.0.0.1:4180/`；`/api/state` 返回原理图几何与网络；`/api/report?format=md` 返回 Markdown 报告；浏览器中点击规则证据可定位器件，点击「在副本上执行改版」返回改版结果。
- 实测结果：在桌面 Edge 与无头 Edge 中验证：点击 B004 证据选中 R1、点击 LED 定位切换到原理图并选中 LED1、点击 PCB 越界器件显示 P002、页面内改版 R1→C21190 返回 `0603WAF1001T5E` 且原工程指纹不变；`test/workbench.test.js` 断言状态/导出/参数校验接口。
- 结论：通过。

## 如何验证其他厂商

使用同一作品版本与上面同一组测试样例，在对应模型/Agent 宿主中加载 `skills/lceda-preflight/SKILL.md`，依次执行四条运行命令并核对退出码与断言结果；通过后按下表补充一行：

| 厂商 | 模型名称与版本 | 接入方式 | 样例 1 | 样例 2 | 样例 3 | 样例 4 | 样例 5 | 样例 6 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DeepSeek | DeepSeek-V4.1-Flash-1214 | Trae CN Agent 宿主 | 通过 | 通过 | 通过 | 通过 | 通过 | 通过 | 通过 |

> 说明：同一家厂商只计一次；未实测的厂商不预先填写，避免虚构兼容性。
