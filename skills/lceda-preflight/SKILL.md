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

1. 先运行只读体检，不修改用户工程：

```bash
node bin/lceda-preflight.js check <工程目录> --json --out reports/check.json
```

2. 退出码含义：0=通过，1=存在 FAIL（或 `--strict` 下的 WARN），2=输入异常。
3. 按报告里的规则编号逐条解释：
   - FAIL 必须修复或明确说明风险；
   - WARN 是可接受的提醒，投板前应人工确认。
4. 需要更严格的门禁时加 `--strict`。

## 规则速查

运行 `node bin/lceda-preflight.js rules` 获取当前完整规则清单。

## 改版流程（在副本上操作）

1. 复制工程目录到临时目录，原始工程保持不动。
2. 使用 `lceda-pro` CLI 打开副本并读取目标器件与替换料引脚。
3. 生成引脚映射与改版计划，确认无引脚冲突后再写入。
4. 保存并重新运行体检，输出改版前后对比报告。

## 边界

- 不要直接编辑 `.eprj3` 源文件（编辑器双向同步，直接改会冲突）；改版必须通过 CLI 或官方接口。
- 不要修改用户原始工程；所有写操作只在显式指定的副本上进行。
- 报告中的证据路径必须真实存在，不得编造检查结果。
