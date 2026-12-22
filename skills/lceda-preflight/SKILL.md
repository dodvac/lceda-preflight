---
name: lceda-preflight
description: "对嘉立创EDA专业版 .eprj3 工程做投板前体检，输出可追溯报告；支持对工程副本做换料改版并复验。"
---

# lceda-preflight 使用说明（给 AI Agent）

当用户给出一个 `.eprj3` 工程目录，要求在投板前检查、找出问题、或做换料改版时使用本 Skill。

## 环境检查

1. 确认 Node.js 可用：`node --version`（需要 22+）。
2. 需要改版功能时，确认嘉立创EDA专业版 4.1.70+ 的 `lceda-pro` CLI 可用：
   - `lceda-pro doctor` 返回 `ok:true`；
   - 没有编辑器窗口时，用 `lceda-pro open --path <工程> --headless true` 创建会话。

## 体检流程

0. 如果用户就在嘉立创EDA专业版里画板、希望直接在 EDA 内看体检结果：安装扩展 `release/lceda-preflight-1.0.6.eext`（EDA 顶部菜单 **高级 → 扩展管理器 → 导入**），然后通过 **高级 → 投板前体检 → 打开体检面板** 使用。面板读取当前打开工程，点击规则证据会在真实原理图/PCB 中选中定位并自动收起面板。扩展源码在 `extension/`，可用 `powershell -NoProfile -ExecutionPolicy Bypass -File extension/pack.ps1` 重新打包。
1. 先运行只读体检，不修改用户工程：

```bash
node bin/lceda-preflight.js check <工程目录> --json --out reports/check.json
```

2. 退出码含义：0=通过，1=存在 FAIL（或 `--strict` 下的 WARN），2=输入异常。
3. 按报告里的规则编号逐条解释：
   - FAIL 必须修复或明确说明风险；
   - WARN 是可接受的提醒，投板前应人工确认。
4. 需要更严格的门禁时加 `--strict`。
5. 需要给用户直观展示时，启动本地可视化工作台（零依赖，默认打开浏览器）：

```bash
node bin/lceda-preflight.js workbench <工程目录> [更多工程...] --port 4173
```

工作台里可以查看原理图/PCB 预览、点击规则证据定位器件、查看 LED 限流/电阻功率核算，并在页面右侧触发副本改版；导出 JSON/Markdown 报告走 `/api/report`。

## 规则速查

运行 `node bin/lceda-preflight.js rules` 获取当前完整规则清单。电气核算规则：E001（LED 限流电流核算）、E002（电阻功率余量核算），核算结果同时出现在报告 `electrical` 字段与工作台「电气核算」页。

## 改版流程（在副本上操作）

直接运行封装好的改版命令（内部会复制工程副本、通过 `lceda-pro` CLI 替换器件、对比引脚并复验）：

```bash
node bin/lceda-preflight.js revise <工程目录> --ref R1 --to C21190 --out <副本目录> --json
```

- `--ref`：要替换的位号；`--to`：立创编号（如 `C21190`）或库内器件名；
- `--out`：副本目录（默认 `<工程名>-revised`），原工程保持不变；
- 退出码 0 表示替换成功、引脚兼容且未引入新的 FAIL；1 表示引脚不兼容或引入新失败；2 表示输入/CLI 异常。
- 报告中的 `plan.pinMapping` 给出每个引脚的坐标与映射结果，`diff` 给出改版前后问题差异。

需要单独操作时，也可以自己用 `lceda-pro open --path <副本.eprj3> --headless true` 开会话，再通过 `SCH_SourcePrimitiveComponent.replace` 执行替换。

## 边界

- 不要直接编辑 `.eprj3` 源文件（编辑器双向同步，直接改会冲突）；改版必须通过 CLI 或官方接口。
- 不要修改用户原始工程；所有写操作只在显式指定的副本上进行。
- 报告中的证据路径必须真实存在，不得编造检查结果。
