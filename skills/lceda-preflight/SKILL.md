---
name: lceda-preflight
description: "嘉立创EDA 叠层与阻抗规划助手（v1.5.0）：结合当前 PCB 真实叠层与 EDA 内置嘉立创 6 套工艺规则表，规划板层结构（2/4/6 层横向对比）与走线线宽，支持一键写入/读回验证/完整还原 EDA 导线与差分规则、独立规划副本写线宽复验与一键删副本、板子体检（相邻参考平面多边形几何覆盖 G01–G09 + 画布定位高亮）及可选 OpenAI 兼容 AI 助手；同源 core.js 零依赖 CLI plan 与 3 个可复现案例（69 项单测）。支持全在线 ONLINE、半离线 HALF_OFFLINE、全离线 OFFLINE 三模式。参赛话题 #嘉立创EDA AI生态热身赛"
---

# lceda-preflight（叠层与阻抗规划助手 v1.5.0）使用说明（给 AI Agent）

赛事话题：`#嘉立创EDA AI生态热身赛`（工具生态赛道；选题：叠层与阻抗规划助手）。

本 Skill 是给协助用户使用或开发本仓库的 AI Agent 的操作指南。**用户让你审查/修改代码或跑离线案例时，你作为 Agent 直接用本机 PowerShell + Node 调用仓库脚本即可，不要把自己当成 EDA 宿主扩展去执行面板 UI 代码。**

## 何时使用哪个入口

- 用户正在嘉立创EDA 专业版（Windows 桌面 APP V4.1+）里看某块 PCB，问「这块板 2 层还是 4 层好 / 50Ω 线宽该画多粗 / 在副本上帮我改一版 / 控阻抗线下面有没有参考地 / 帮我把线宽写进规则」→ **EDA 扩展（`.eext`）**。
- 用户要离线跑脚本、批量规划叠层与阻抗、改参数做灵敏度测试、跑验收案例，或当前无法打开 EDA GUI → **CLI `plan`**（零第三方依赖、Node ≥22、无需 API Key、纯本地计算）。
- 用户问「接入了哪家大模型 / 模型兼容性如何」→ 如实分三层回答：① 未填 Key 时纯本地零联网 100% 可用（全在线/半离线/全离线三模式实测通过）；② **本地开源大模型已实测通过**：本机 Ollama `0.35.1` 跑开源权重模型 `qwen3:4b`，`scripts/verify-local-model.mjs` 8/8 样例通过（`docs/evidence/v150/model-local-qwen3-run.json` `vendorVerifiedPass: true`），且在官方安装 `.eext` 的原生面板 iframe 内 5 步 AI 链路全过（`docs/evidence/v150/eda-live-ai-local-ollama.json` `allStepsPass: true`）；③ **商业付费云端大模型已实测通过 DeepSeek 1 家**（2026-12-25 提交前补充实测，模型请求标识 `deepseek-chat`、实际路由版本 `deepseek-flash`（DeepSeek-V4.1-Flash），同一组 8 样例 8/8 通过 `vendorVerifiedPass: true`，证据 `docs/evidence/v151/model-deepseek-run.json`）；其余商业厂商（OpenAI/Kimi/百炼等）未实测、不计入通过数，详见 `docs/model-compat.md`。不要编造任何未测厂商记录。

---

## 一、EDA 扩展（主入口）

- **成品安装包**：`release/lceda-preflight-1.5.1.eext`（`extension/extension.json` 与 `package.json` 版本均为 `1.5.1`；UUID `6f2d9c4a8b7e4f1d9a3c5e7b2d4f6a8c`）。
  - 定稿包大小：**112,464 字节**（约 109.8 KB）；SHA-256：`78ab5711fceb92e4713bac12c8b0afc8f24b1ce4550ef6edcee510dc4ee01e56`（包内 7 文件与 `extension/` 源码逐字节一致）。
- **安装步骤**（提示用户照做）：
  1. 嘉立创EDA 顶部菜单 **高级 → 扩展管理器(E)...**。
  2. **必须先切到「已安装」页签**（停留在「发现/在线」页签时，自动化脚本向 `input[type=file]` 塞文件可能不触发导入，手动导入也可能入口不对）。
  3. 点「导入扩展」选择 `release/lceda-preflight-1.5.1.eext`，提示导入/更新成功后关闭扩展管理器。
  4. **三种运行模式扩展列表互相独立（极其重要）**：嘉立创EDA 的 `ONLINE`（全在线，原生蓝标「全在线」）、`HALF_OFFLINE`（半离线，原生蓝标「半离线」）、`OFFLINE`（全离线，原生蓝标「**全离线**」，不是「离线」二字）三套工作区的扩展列表互相隔离。如果用户在全在线下装好了，切到全离线看不到菜单，必须切到全离线模式后重新进「扩展管理器 → 已安装」再导入一次同一个 `.eext`。
  5. 另外：官方 `mode.switch` API 不支持从全在线运行中热切到半离线或全离线（返回 `online-mode`），需要按目标模式各自启动客户端使用。
  6. **「外部交互」权限**：实测官方导入后默认 `isEnable=true`、`isAllowExternalInteractions=false`。纯本地功能不需要该权限；使用 AI 助手时建议在「扩展管理器 → 已安装」中为本扩展开启「外部交互」（自动化可用官方消息总线 `extensionApi.setExtensionStatus`，参数 `{ uuid, statusName:'isAllowExternalInteractions', status:true }`），然后刷新/重启一次编辑器窗口让扩展入口正常加载。开启后官方原生面板 iframe 内原生 `fetch` 连本机 Ollama 已实测成功。
- **打开方式**：先在 EDA 里双击打开一个 **PCB** 文档，再点顶部菜单 **高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划**（原理图 `sch` 与主页 `home`/`blank` 的 headerMenus 也注册了同名菜单，但未打开 PCB 时面板会提示先打开 PCB；`sch`/`pcb` 下另有「关闭规划面板」）。面板在宿主中以 `eda.sys_IFrame.openIFrame('/iframe/index.html', ...)` 浮窗形式打开（外层原生浮窗标题「叠层与阻抗规划 · lceda-preflight」，内部同源 `blob:https://pro.lceda.cn/...` iframe id 为 `lceda-plan-panel`，由扩展宿主代理注入 `eda` API）。
  - **窄窗口菜单折叠提醒（实测发现）**：在 1440 像素宽视口下，EDA 顶栏会把「高级」折叠进更多菜单（DOM 里坐标错位或不可见）；窗口最大化（或 ≥1920 宽视口）时「高级(A)」直接显示在顶部菜单栏（实测 `top≈8`、`x≈827`），原生菜单文字 DOM 结构为 `div.eda-menu-item-text > span`。本次已用纯鼠标事件真实点击三级菜单在 1920×1080 下打开面板成功（证据 `docs/evidence/v150/official-eext-install-verify.json` `nativeMenuOpenProof.pass: true`）。
- **重新打包**：`npm run pack:eext`（等价于执行 Windows PowerShell `powershell -ExecutionPolicy Bypass -File extension/pack.ps1`；脚本使用内置 zip 库，不依赖系统 `tar`/`7z`，自动做 7 文件条目完整性校验并同步输出到 `dist/` 与 `release/`）。
  - **防 BOM 坑**：绝不用 Windows PowerShell 5.1 的 `Set-Content -Encoding UTF8` 去改写项目里的 `.js` / `.json` 源文件（会写入 UTF-8 BOM，导致 EDA 解析 JSON 或脚本失败）；改写代码请用编辑工具或 Node `fs.writeFileSync(path, content, 'utf8')`。
  - 改了 `extension/` 内任何文件后，用 `pack.ps1` 重新打包再导入，并且每次修改建议递增 `extension.json` 的 `version` 便于确认客户端加载的是新版（测试导入失败时可在扩展管理器先卸载再导入）。

---

## 二、面板 6 个页签（真实顺序：板层规划 → 线宽规划 → 工艺对账 → 板子体检 → 规划报告 → AI 助手）

顶部有工艺表来源下拉（6 套内置嘉立创工艺表 + 导入自定义 JSON）、铜厚档（0.5/1/2 oz）与「重新读取」。左栏为「当前叠层」剖面、「当前生效板厂工艺」参数（支持直接微调最小线宽等字段，或点预设 chip）与「文件/导入导出」卡片。首次打开中央有「新手三步上手」引导卡（可关闭）。

### 1. 板层规划（`data-view="plan"`）
- 展示真实叠层摘要与 **2/4/6 层共 9 组候选叠层横向对比表**（含单端线宽、差分线宽/间距、是否满足最小线宽工艺、本地决策结论如「优先 4 层，4 层已够用，不用为了阻抗单独上 6 层」）。
- 参数输入 `#pfLayers`（2/4/6）、`#pfSingle`（默认 50Ω）、`#pfDiff`（默认 90Ω）、`#pfBoard`（板厚 1.0/1.2/1.6/2.0mm）改动即重算（越界中文警告并恢复原值）；`boardMm` 非 1.6mm 时按目标板厚真实调整候选介质厚度（`v1.4.0-4` 单测保证）。
- 「副本试 2 层 / 副本试 4 层 / 副本试 6 层」走 `applyStackPlanToCopy(n)`：**只在规划副本上**调用 `setTheNumberOfCopperLayers` 改铜层数，自动回到板层规划页复算，原板层数不动。

### 2. 线宽规划（`data-view="impedance"`）
- 按 `网络 + 走线层 + 当前线宽` 分组展示实算阻抗 Z0/Zdiff、目标值、偏差百分比、建议线宽与工艺校验。
- **自动分类防误判（v1.5.0 白名单 `SIGNAL_NONE_RULES` 与 `classifyNet`）**：
  - 电源与地（`GND`、`AGND`、`3V3`、`VCC+3.3V`、`USB+5V` 等）自动标「不控」，不误判为 USB 差分；
  - 晶振网络（`OSCL1`、`OSCL2`、`XIN` 等）**标为「不控·晶振」**（绝对不要把晶振脚设成 50Ω！）；
  - 细分标签给真实解释（`v1.5.0-geometry-4` 单测）：`不控·功率/驱动输出（非传输线）`（如 TB6612 的 `AO1`~`DO4`）、`不控·PWM/调速控制信号`（如 `PWMA`/`PWMB`/`STBY`）、`不控·调试接口`（SWD/JTAG/串口等按规则）、`不控·低速控制/指示灯`（MDIO/CEC/LED 等）；
  - `RGMII`/`SCK` 等边界高速信号只列为「候选待确认」，不盲目自动判 FAIL；带明确差分边界命名的 MDI 对接口识别为 100Ω 差分（`v1.5.0-C1`）。
- 自定义目标校验：单端 `20~150Ω`、差分 `50~200Ω`。非法输入（例如输入 `5`）弹黄色警告横幅并提示「自定义目标未生效」，底部状态栏同步提示；**尚未设置任何目标时**显示「空目标不乱写」提示且禁用「一键写入导线/差分规则」按钮。
- 手动目标按 `origPcbUuid` 持久化到 `localStorage`（键 `lceda-plan-targets-v1`）；预设 chip 不覆盖网络下拉框当前选中项。
- **「⚡ 一键试算 50Ω 目标」按钮（`#btnQuickTargets`）**：自动挑选最多 4 组普通信号（排除电源地、晶振、已有差分配对、功率输出、PWM；**不覆盖用户手动已设置的目标**），只写入面板内存试算，不写走线、不写 EDA 规则。2 层 1.6mm 板会立刻暴露 50Ω 需 ~108mil 超差 +160% 的现实问题。

### 3. 在副本改线宽复验与副本生命周期（线宽规划页按钮触发）
- **副本改宽只动副本**：调用 `ensureCopy(false)`（若当前已存在本工具创建的有效副本则直接复用，避免先切 4 层后改线宽又把层数退回 2 层的问题）；新副本用 `E.dmt_Pcb.copyPcb(origUuid)` 创建（**严禁传第二参数中文 `boardName`**——该参数在嘉立创 API 里指 Board 板组名，传中文名会触发「复制图页需要保存后进行」原生弹窗且 Promise 悬挂或返回 `undefined`）。
  - 复制后必须先 `openDocument` / `readDocument` 确认新文档打开就绪，**再调用 `modifyPcbName` 改名**为 `原名_规划副本_xxxx`（未打开文档直接改名会静默返回 `false`）。
  - `dismissCopySavePrompt` 遇到 EDA 原生「复制图页需要保存后进行」弹窗只自动点【否】，绝不点【是】；若因此未复制成功，如实提示用户是否自行先保存（工具本身绝不替用户按 Ctrl+S）。
  - 写线宽通过 `E.pcb_PrimitiveLine.modify(primitiveId, { lineWidth })` 仅作用于副本上的图元，改完重读副本走线自动复算阻抗生成「副本应用与复验记录」表（如实区分直接改写 N 段与相邻同宽加宽自动合并达标 M 段）。
- **琥珀色副本提示条**：查看或持有副本时顶部常驻琥珀色提示条，含：
  - `#topBackOrigBtn`「切回原 PCB 查看」；
  - `#topDelCopyBtn`「🗑 删除副本并回原板」（调用 `deleteCopyAndBackToOrig()`，删除副本并切回原板后回查图页列表确认已清理；**用户自己原本就有的历史副本绝不删除**）。

### 4. 一键写入 / 读回 / 完整还原 EDA 规则（v1.5.0 重点可靠性机制）

在 `extension/iframe/app.js` 中对应函数为 `applyRulesToEda`（写入）、`writeCurrentRulesVerified`（写入并核对）、`restoreEdaRules` / `restoreRulesCore`（还原）：

1. **快照备份 `S.ruleBackup`**：保存 `getCurrentRuleConfiguration().config` 深拷贝、`getNetRules()` 完整数组、当前激活规则表名 `name`、当前 `pcbUuid/pcbName` 以及写入前账号模板库名称清单 `userTplNames`（通过 `E.pcb_Drc.getAllRuleConfigurations()` 收集）。
2. **规则构造与写入**：
   - `core.planRuleGeneration` 合并相同线宽为一条 `Plan_W_...` 规则，`core.buildEdaRulePayload` 生成规则与绑定。
   - 调用 `E.pcb_Drc.overwriteCurrentRuleConfiguration(payload.config)` —— **必须传 `.config` 内层对象**（传 `{name, config}` 外层对象会被 EDA 拒绝返回 `false`）。
   - 新增规则一律 `isSetDefault: false`（EDA 强制每类规则恰好 1 个默认项，抢默认会导致写入失败或覆盖原默认规则）；数值单位跟随当前配置 `unit`（`mil` 或 `mm`）。
   - 调用 `E.pcb_Drc.overwriteNetRules(netRules)` —— **必须传完整 `netRules` 数组**，只改本次要绑的 `Track` 规则名，其余规则保留；差分正负两个网络同时写入 `netToTrack` 保证线宽 `w` 立即生效（`v1.5.0-C3`）。
3. **读回核对**：写入后立刻重新读 `getCurrentRuleConfiguration()` 与 `getNetRules()` 逐项核对 `Track` 线宽与 `Physics['Differential Pair']` 定义，生成带 `data-ok="1"` 的读回验证表。
4. **还原闭环（`restoreRulesCore(b, E)`，务必按此真实逻辑转述）**：
   - **切回表名**：若备份表名与当前表名不一致（尤其是下面第 5 点内置表自动另存情形），优先通过宿主消息总线（`window.parent.gVars.extensionApiMessageBus2` 等）调用 `extensionApi.PCB_Drc.overwriteCurrentRuleConfiguration`，同时传 `{ ruleConfiguration: b.config, configName: b.name }` 并**严格检查返回值为 `true`**；总线不可用或返回非 `true` 时回退 `writeCurrentRulesVerified` 公开 API 再补一次表名恢复尝试。（源码根因：`getAllRuleConfigurations()` 返回的模板 `config` 缺少 `Creepage Distance` 等默认必填规则字段，直接拿它传 `configName` 会被 `validateDefaultRulers` 拒绝返回 `false`；只有用备份的完整当前 `b.config` 才能通过校验。）
   - **恢复完整网络绑定**：写回 `b.netRules` 全量快照，若读回发现仍有偏差自动收敛重试一次。
   - **清理本次新增的临时模板**：只有当某模板名**同时满足**① 不在 `b.userTplNames` 中、② 不等于备份表名 `b.name`、③ 不等于当前激活表名（非激活）这三重条件时才调用 `deleteRuleConfiguration(name)` 删除，**绝不动用户原有模板和当前激活模板**，删后再核对一次表名与规则没漂移。
   - **会话内还原，绝不调用 `pcb_Document.save()` 保存整板（v1.5.1 重要安全边界）**：恢复完成后等待约 0.5s 再做读回核对，并明确提示用户未替其按 Ctrl+S。**这一点口径必须准确**：
     - 插件**从不发送 Ctrl+S、从不主动保存试算中的规则或副本改动**；在还原阶段也**从不调用 `E.pcb_Document.save()`**（v1.5.0 曾调用过一次，v1.5.1 已删除，避免把用户画布上未确认的走线改动连带保存到云端）。规则内容、表名与临时模板在当前会话内已 100% 还原；如用户希望将规则固化到云端，提醒其在确认画布无误后自行按一次 Ctrl+S。
     - 若 `Rule`、`Net` 绑定、表名全部一致则明确提示「已 100% 还原……未替你按 Ctrl+S」；若仅 `Safe Spacing` 对称矩阵个别镜像单元被 EDA 自动规范化补齐而核心 Track/差分规则、表名、全部绑定一致（TB4 实测 6 个镜像格 `12.0~12.5`），面板会**如实说明不虚报整体 JSON 100%**。
5. **嘉立创内置工艺表的保护性自动另存机制（源码级事实，遇到时如实解释，别当 Bug 慌）**：
   - 嘉立创公开 API `pcb_Drc.overwriteCurrentRuleConfiguration` 的宿主源码规定：当当前激活的 `ruleTemplateName` 属于 6 套内置表 `JLCPCB Capability(...)` 之一时，宿主会**自动把修改另存为一张新自定义规则表（如用户原本有 `自定义配置`~`自定义配置4`，新表就叫 `自定义配置5`）**，避免用户直接污染官方内置工艺表。
   - 因此 v1.5.0 在检测到原激活表名是 `JLCPCB Capability(...)` 且发生了自动另存时，会在面板成功横幅和提示中如实写明：「EDA 按其保护机制自动将试算修改另存为自定义规则表『xxx』，还原时会自动切回原内置表并清理这张临时表」。实测证明这套闭环能把内置表名、全部绑定和模板库在全新实例从云端重拉后恢复到原始状态（见 `docs/evidence/v150/tb4-template-name-restore-proof.json`）。
6. **差分绑定 API 限制**：`overwriteNetRules` 只改普通 `Track` 绑定，嘉立创扩展 API 暂未开放「差分网络对（`NetDifferentials`）→ `Differential Pair` 差分规则」的一键绑定接口。`w` 经 Track 规则绑正负网络立即生效，`w/s` 写入差分规则列表；面板勾选「同时更新默认差分规则」可更新默认差分规则。对用户必须如实说明这一点，不要宣称已完成差分规则精确间距绑定。

### 5. 工艺对账（`data-view="process"`）

- 10 项工艺对账 `P01–P10`（层数、板厚、铜厚、最小线宽、最小孔径、孔环、孔间距、参考平面等）。
- **6 套嘉立创内置工艺表解析 `parseJlcRuleConfig`**（兼容两种键名 `copperThickness1oz` 与 `trackWidth`、扁平和 `form.data` 两种结构、`unit:'mil'` 换算 mm、官方拼写少 f 的 `differentailPairSpacingMin`、`Safe Spacing` 下三角矩阵 `pickSafeSpacingGap`）：
  - 实测 1oz 值：2 层板 `0.127/0.254/0.3mm`，多层板 `0.102/0.254/0.2mm`，单面板 `0.102/0.254/0.3mm`，高频板 `0.102/0.254/0.25mm`，铝基/铜基板 `0.102/0.254/1.0mm`。
- **条件变化按钮「最小线宽门槛提到 15mil (0.381mm) 演示 FAIL」（`strict15`）**：是把**最小线宽门槛**提高到 `0.381mm`（用来演示加工门槛抬高后原板 0.203mm 细线 P04 从「需确认」变成「不通过」），**不是把走线线宽改粗到 15mil**！转述给用户时千万别说反。预设还有 `strict6`（6mil 松）、`relax4`（放宽）与 `reset`（恢复默认）。
- 左栏微调合法范围校验；导入损坏 JSON 或无有效工艺字段的 JSON **保留原有 `S.procOverride`** 并弹中文警告；有覆盖时显示「自定义覆盖 N 项生效中」。
- 普通版客户端 `getDfmAvailability()` 返回 `false` 时顶部提示「普通版无 DFM (getDfmAvailability=false)，以下为按板厂工艺参数对账」。

### 6. 板子体检（`data-view="audit"`，第 4 个页签，只读）

- **9 项固定卡片 `G01–G09`**（由 `core.boardAudit()` 计算；卡片标题随 OK/WARN/FAIL 状态动态变化，`core.js` 行 ~2147–2342）：
  - `G01` 相邻铜层参考覆盖（<20% 或无相邻参考铜报 `FAIL`，局部不完整 `WARN`）；按**叠层物理相邻**找参考铜层（Top 相邻 Inner1=15、Bottom 相邻 Inner2=16，而不是 `layerId` 数字 ±1），支持 `PLANE` 内电层和 `layerStatus=2`（HIDDEN 但激活）的内层（`v1.5.0-2`、`C5`）。
  - `G02` 多个独立地网络分别铺铜（如 `AGND`+`GND`）报 `WARN`；整板无地铜报 `FAIL`。
  - `G03` **只针对地网络**铺铜的网格（hatch/grid）填充报 `WARN`（非地信号铜的网格不混进来）。
  - `G04` 覆铜开启 `preserveSilos`（保留孤岛）报 `WARN`。
  - `G05` **不同父覆铜框**之间地铜几何重叠/优先级切分报 `WARN`；**同一母 Pour 隔离出的多个铜岛互不判重叠**（`v1.5.0-geometry-1`）。
  - `G06` 控阻抗走线跨层换线后相邻参考丢失报 `FAIL`、参考地网络切换报 `WARN`。
  - `G07` 网格铜线宽低于工艺下限 `WARN`（统一按父 Pour 的 mm 线宽 `lineWidthMm` 核对，网格线段若从 `Poured` 读长度不再乘 MIL，`v1.5.0-geometry-3` 与 `geometry-5`）。
  - `G08` 只提示嘉立创实时 DRC 开关状态，**刻意不重复做间距/短路/未连接电气 DRC**。
  - `G09` 汇总各控阻抗层相邻参考来源；若内层介质厚度含估算值额外提示「参考层映射需复核」。
- **多边形几何覆盖是怎么算的（v1.5.0 已实现的口径，修正旧版错误说法）**：
  - 数据源：`pcb_PrimitivePour.getAll()`（覆铜属性：`net`、`layerId`/`layer`、`fill`、`priority`、`preserveSilos`、`lineWidth`、`complexPolygon`/`getState_complexPolygon`）+ **`pcb_PrimitivePoured.getAll()`（EDA 重建覆铜后的实际实心铜区 `complexPolygon` 多边形）**，以及 `pcb_Drc.getRealTimeDrcStatus()`。
  - **局部坐标不是不能用**：本工具通过文档坐标换算与实测比例校准（用覆铜 bbox / 走线全局坐标对齐），把覆铜多边形与走线坐标转换到同一坐标系，对走线采样点做点在多边形内（含 ARC 离散与奇偶挖空）判定，**算出相邻参考平面的几何覆盖比例/百分比**（单测 `v1.5.0-3`、`v1.5.0-6`、`UI2` 均有覆盖比例断言，如约 50% 跨分割报 WARN）。
  - **仍不能做的事（保持诚实）**：覆盖百分比是**几何投影覆盖**，不等于电磁场仿真结果——**不算电磁阻抗偏移量多少 Ω**，不替代板厂阻抗计算；`zoomToSelectedPrimitives()` 返回的 bbox 实测偏大不可靠，不要拿它当精确图元 bbox。
  - **实心铜与网格区分**：只有 `pf.fill === true`（或实心 Poured 区域）才计入连续参考铜面，`fill === false` 的网格线不算连续实心铜。
  - **Poured 未重建诚实提示**：如果覆铜框存在但 `getAll()` 中匹配不到该框的 `Poured` 重建铜区（例如用户刚改了覆铜但没点「重建覆铜」），面板顶部出现黄色提示「有 N 块覆铜未读到重建后的实际铜区（Poured），已暂按覆铜框轮廓估算……建议在 EDA 中执行『重建覆铜』后点『重新读取』」，绝不把估算当精确实测。
  - **去重与可读性**：`poursPerLayer` 芯片与列表里网络名去重、按父覆铜框计数并注明实心铜区数（不会出现几百个 `GND` 刷屏，`v1.5.0-geometry-2`）。面板用 `S._refCache` 缓存几何覆盖计算结果，切换工艺表或改阻抗目标重渲染时复用缓存（单测 `UI5` 断言重复多边形扫描次数为 0），点「重新读取」文档后缓存自动失效重算。
- **「PCB 中定位」与绿色悬浮返回**：点卡片按钮调用 `locateAuditLayer(layer)`：在当前文档选中该层控阻抗相关走线（无控阻目标时兜底选普通信号走线，上限 300 段）→ 缩放至选中图元 → 隐藏面板 iframe 并在 `window.top.document.body` 挂 `#lceda-plan-return-fab` 绿色悬浮按钮（文字含定位层名与高亮段数）→ 点击后 `sys_IFrame.showIFrame('lceda-plan-panel')` 恢复面板并移除按钮。线宽规划卡片定位走同一套机制。

### 7. 规划报告（`data-view="report"`，第 5 个页签）

- 汇总叠层结构表、2/4/6 层对比、阻抗核算、工艺对账与参考平面检查结论的 Markdown。
- 「复制 Markdown」三级降级：用户点击手势内同步 `execCommand('copy')` → Clipboard API → 自动全选文本引导 Ctrl+C（兼容 iframe 剪贴板权限限制）；复制/下载同时更新顶部横幅与 `#stageFoot` 状态行。

### 8. AI 助手（`data-view="ai"`，第 6 个页签，可选，默认未启用）

- 未填 Key 时徽标 `未启用`，纯本地零联网，其余全部功能完整可用。配置 Base URL / API Key / Model 后点「测试连接」，成功后自动 `AI.saveSettings` 启用（徽标变「已启用」），Key 只存本机 `localStorage`。
- 自然语言指令 → `chatCompletion`（OpenAI 兼容 `/chat/completions`，401 给中文报错，400 不支持 `response_format` 时自动去掉该字段单次重试一次，**思考模型 `max_tokens` 被思考链耗尽导致 `content` 空且 `finish_reason=length` 时自动提额到 `max(4096, 4*curMaxTokens)`（≤16384）单次重试一次**，只用 OpenAI 标准字段不发私有参数；`extractJson` 兼容代码块）→ `validateActions` **8 个动作白名单**校验（入参键名为 `action` 不是 `type`，返回 `{ valid, rejected }`）：
  - 8 个动作键名（`ai.js` `ACTION_KEYS`）：`setNetTarget`、`setProcess`、`setProcessPreset`、`planStackup`、`switchView`、`applyWidthsToCopy`、`applyRules`、`restoreRules`；
  - 单次指令最多解析 **20 个**动作；未知动作或越界参数（单端非 20~150Ω、差分非 50~200Ω、层数非 2/4/6 等）全部进 `rejected` 不执行；
  - 模型**只下指令不给线宽数值**，线宽由本地公式算；`applyWidthsToCopy` 过 fallback 安全锁后直接在**独立规划副本**写线宽并复验（不弹 `confirmInline`、原板不动）；**只有 `applyRules` / `restoreRules`** 写规则/还原规则前弹 `confirmInline` 确认条（点取消、按 `Esc`、或 **60 秒超时**自动取消，均**不改 EDA 规则**；`v1.5.0-UI3` 单测验证）；叠层未正常读取（fallback）时安全锁 `UI1` 拦截所有改板/写规则动作。
  - 本地模型实测配置与超时：本机 Ollama 填 Base URL `http://127.0.0.1:11434/v1`、模型 `qwen3:4b`、API Key 填任意非空占位串（如 `ollama`），若跨域预检被拦则在启动 Ollama 前设环境变量 `OLLAMA_ORIGINS=*`。面板「测试连接」`maxTokens:16, timeoutMs:25000`、「AI 解析并执行」`maxTokens:1200, timeoutMs:120000`、「生成 AI 解读与建议」（按钮 `#btnAiExplain`）`temperature:0.3, maxTokens:1400, timeoutMs:180000`（模块默认 `temperature:0.2`）。配置存储在 localStorage 键 `lceda-plan-ai-settings-v1`，AI 视图函数名为 `renderAiView()`（不是 `renderAi`），Markdown 简渲染 `mdLite` 支持 `#~####` 标题（`.md-h`）、`**粗体**` 与行内代码。

---

## 三、CLI `plan`（离线，Node ≥22，零依赖）

### 运行命令

```powershell
node bin/lceda-preflight.js plan <input.json 路径或案例目录> [--json] [--markdown] [--out <报告.md>] [--json-out <数据.json>] [--strict]
# 若已执行 npm link，也可直接用 lceda-preflight plan ...

# 一键核对 3 个案例（预期 3/3 通过，74/74 项检查通过，退出码 0）
node cases/run-cases.mjs

# 全量 69 项单元测试（必须带 test/*.test.js glob 或 npm test，不要裸写 node --test，防止扫到无关目录或依赖 shell 展开差异）
node --test test/*.test.js
# 或 npm test

# 离线端到端自检（8 项：5 个 JS 语法检查 + 69 单测 + 3 案例 + .eext 包结构校验，预期 8/8 通过）
node scripts/run-e2e.mjs
```

### 参数与退出码（精确）

| 场景 | 默认退出码 | 加 `--strict` 退出码 |
| --- | :---: | :---: |
| 结论 `OK` | `0` | `0` |
| 结论 `FAIL`（工具正常跑完算出了 FAIL） | **`0`** | **`1`** |
| 输入异常（文件不存在、目录缺 `input.json`、JSON 语法非法） | `2`（stderr 中文错误） | `2` |

- 入参可传**案例目录**（自动找目录下 `input.json`）或**具体 `.json` 文件路径**。
- `--json` 打 JSON 到 stdout；`--markdown` 打 Markdown 到 stdout；`--out <md路径>` 写 Markdown 文件不影响 stdout；`--json-out <json路径>` 直接写 UTF-8 JSON（PowerShell 下推荐用它代替 `>` 重定向，避免 `>` 把文件写成 UTF-16 编码导致后续 JSON 解析失败）。
- `help` / `--help` / `-h` 显示帮助（退出码 0）；`version` / `--version` 显示版本（退出码 0）。注意 `help` 底部通用「退出码」说明块是按早期 `check`/`revise` 语义写的，`plan` 子命令以本节 `plan` 专节退出码规则为准。

### `input.json` 输入结构关键字段

传给 `runPlan`（`src/plan/run-plan.js` 调用 `core.evaluatePlan`）的 JSON 结构：

- `stackup`：叠层数组（支持直接传 EDA `getStackup()` 数组或 `{ layers: [...], unit, totalThickness }` 等结构；厚度支持 `mil` / `mm` / `um` 自动量级识别换算，铜层与介质交替，标 `type`/`kind` 区分信号层/平面层与介质）。
- `traces`：走线数组 `{ net, layerId, wRaw, x, y, x1, y1, x2, y2 }`（坐标和线宽按叠层单位或显式单位换算）。
- `vias`：过孔数组 `{ holeDiameter, diameter, x, y, net }`。
- `pours`：铺铜数组 `{ net, layerId, fillKind, priority, rectMm }`（用于参考平面几何覆盖与优先级裁决，写案例时可用 `rectMm` 简单矩形）。
- `diffPairs`：显式差分对数组（可选，不给则按网络后缀自动配对）。
- `targetSingleZ0`（默认 50）、`targetDiffZ0`（默认 90）、`overrides`（按网络名单独覆盖阻抗目标，如 `{ "RF_ANT": { "z0": 75 } }`）、`processBase`（基准工艺对象 `{ minTraceMm, clearanceMm, ... }`）、`processOverrides`（当前工艺覆盖，如 `{ "minTraceMm": 0.2032 }`）、`plan`（叠层规划参数，如 `{ targetLayers, targetSingle, targetDiff, boardMm }`）。

### 3 个可复现案例的预期结果（详见各目录 `expected.json` 与 README 第四节）

- **案例 1 `cases/case-1-4layer-usb/`**（4 层 G-S-S-G 健康板）：
  - `USB_DP/USB_DM` 合并为 1 组差分（`kind="diff"`、`paired=true`、`targetDiff=90`），`zDiff` ∈ [88,92]（约 `90.18Ω`），`status="OK"`；`CLK_50M` 单端 `z0` ∈ [49.5,50.5] `OK`。
  - `OSCL2`、`MDIO` **不自动控阻**（`analysis.controlled.length === 2`），`RGMII_TXD0` 只列候选。
  - `status="OK"`、`summary` 为 `ok=2, warn=0, fail=0`、`checks.status="OK"`（`P08`/`P09`/`G01` 全 `OK`）、`refCoveragePct=100`、`compare.recommendation.suggestedLayers=4`，Markdown 含「差分 90Ω」。默认与 `--strict` 退出码均为 `0`。
- **案例 2 `cases/case-2-2layer-mismatch/`**（2 层 59.449mil 厚介质板强跑 USB 差分，Bottom 连续 GND）：
  - 相邻参考平面是好的：`refPlaneMissing=false`、`P08="OK"`、`G01="OK"`、`checks.status="OK"`（证明查的是相邻参考层而非同层铺地，10mil 线宽也满足加工工艺）。
  - 但阻抗超标：单端 `z0` ∈ [129,131]（**`130.1` 是单端阻抗 Ω 值，不是建议线宽**！报告文本含 `130.1`），差分 `zDiff` ∈ [144,149]（约 `146.8Ω`），合并差分组 `status="FAIL"`，`analysis.controlled.length=1`、`summary.ok=0, fail=1`、`status="FAIL"`，`suggestedLayers=4`。
  - 退出码：默认 `0`，加 `--strict` 为 `1`。
- **案例 3 `cases/case-3-process-change/`**（Inner1 GND 被优先级 10 的 `3V3` 铜岛覆盖 + 2oz 工艺收紧对照）：
  - 优先级裁决后 `USB_DP` `refPlaneMissing=true`、`refCoveragePct=0`，`P08` 在基准工艺与当前工艺下**均为 `FAIL`**、`G01` 也 `FAIL`（跨分割是物理布局问题，不随工艺参数变；未知 `layerId` 不伪造映射）。
  - 受控工艺变化：`processOverrides` 把 `minTraceMm` 从 `0.102` 收紧到 `0.2032`（2oz 8mil），`overrides` 指定 75Ω 的 `RF_ANT` 反算建议线宽 `suggestMm` ∈ [0.14,0.16]（约 `0.1502mm`）低于新工艺下限 → **`P09` 从基准 `OK` 变为当前 `FAIL`**。
  - `summary.ok=0, fail=3`、`status="FAIL"`，Markdown 含「建议线宽工艺可实现性」。退出码：默认 `0`，加 `--strict` 为 `1`。

---

## 四、必须如实转述给用户的口径与限制

1. **阻抗精度**：IPC-2141A 微带/带状线近似与奇模耦合近似（精度量级约 ±10%），是**画线前规划参考**，正式阻抗订单以嘉立创板厂出具的阻抗计算报告与实测为准；未做电磁场仿真，不给「阻抗偏移几 Ω」的仿真结论。
2. **内层介质估算（副本改层数后）**：EDA 4.1.128 中在副本调用 `setTheNumberOfCopperLayers()` 后，`getStackup()` 不自动刷新内层介质厚度，且扩展 API 不支持写介质厚度。工具对新增内层的介质按剩余板厚均摊**估算**并在左栏、G09 和报告里明确标「估算/需复核」；下板前必须让用户在 EDA「图层管理/层压结构」核对真实 PP 与芯板厚度。
3. **普通版无正式 DFM**：`getDfmAvailability()` 为 `false` 时，工艺对账用的是 EDA 内置嘉立创工艺规则表与几何参数做阈值对账，不等同板厂正式 CAM 审核报告。
4. **原板保护口径（两层分开讲清楚）**：
   - **原板图元（走线/过孔/铺铜/板框/叠层铜层数）**：扩展从不修改原板图元（走线线宽和层数修改全部在独立规划副本上做）。四块真实板实测走线哈希前后不变，本地 `.eprj2` 原件 SHA-256 不变。
   - **规则配置**：写规则会写入当前会话规则配置使 EDA 标脏。工具写前自动备份快照，用户点「还原写入前规则」后在当前会话恢复规则内容、表名、清理临时模板并读回核对（v1.5.1 起不调用 `pcb_Document.save()`、不自动保存整板；如用户想把规则持久化到云端，提醒其确认画布无误后自行按 Ctrl+S）。提醒用户：**试算规则未还原前不要自己手动 Ctrl+S 保存原工程**；遇到 EDA 原生「复制图页需要保存后进行」弹窗工具只点【否】；v1.5.1 起若未弹保存提示但仍未拿到副本会自动安全重试 1 次，仍失败则请让用户自行决定是否先保存原工程（工具绝不替用户点【是】或发 Ctrl+S）。另注：EDA 有未保存修改时原生 `copyPcb` 会拒绝执行，这是嘉立创官方限制而非工具故障。
5. **AI 诚实口径**：可选 OpenAI 兼容模型指令入口，未配 Key 时纯本地零联网全功能可用。**本地开源模型已实测**：本机 Ollama 0.35.1 运行 `qwen3:4b`（通义千问开源权重，本地推理），`node scripts/verify-local-model.mjs` 8/8 样例通过（`docs/evidence/v150/model-local-qwen3-run.json`），官方安装 `.eext` 原生面板 iframe 内 AI 5 步链路 5/5 通过（`docs/evidence/v150/eda-live-ai-local-ollama.json`）。**商业付费云端大模型已实测通过 DeepSeek 1 家**（`deepseek-chat` / 实际版本 `deepseek-flash`，2026-12-25 补充实测同一组 8 样例 8/8 通过，证据 `docs/evidence/v151/model-deepseek-run.json`）；其余商业云端厂商未实测、不计入通过数，本地 Ollama 开源权重推理也绝不能说成阿里云百炼/OpenAI 商业 API 实测通过。
6. **仓库真实交付文件核验**：写文档或向评委承诺任何文件/截图路径前，先用 `Test-Path` 或 `ls` 确认文件真实存在于 `D:\lceda-preflight` 下（不要引用旧版 1.4.6/1.4.8 截图冒充 v1.5.0 新功能）。当前推荐证据都在 `docs/evidence/v150/`、`docs/screenshots/online-v150/` 和 `docs/screenshots/modes/`。

---

## 五、非主线功能说明（保留兼容，不主推）

CLI 中保留了立项方向聚焦前遗留的早期子命令：`check`（离线 `.eprj3` 原理图规则检查）、`workbench`（早期可视化工作台）、`revise`（器件替换副本与复验）以及 `rules`。**它们不属于本次「叠层与阻抗规划助手」赛道主线**，不要向用户主推，也不要在验收材料里拿 `LED 过流`、`R1 换 C21190` 之类的旧案例冒充当本次阻抗案例。主线统一是 **EDA 扩展 6 页签面板 + CLI `plan` + `cases/` 下 3 个阻抗与叠层案例**。默认 `npm test`（`node --test test/*.test.js`）为 69 项纯离线单测，不联网、不需要官方 CLI 登录态；联网拉取立创商城 `C21190` 的集成测试已移至 `npm run test:revise-integration`（位于 `integration-tests/revise-cli-integration.mjs`），不要把它加回 `test/` 目录导致评委断网报错。单测中保留了早期 `preflight.test.js`/`revise.test.js`/`workbench.test.js` 共 10 项作为向后兼容回归（总计 69 项里主线相关测试为 59 项）。

## 六、核心代码位置速查

- `extension/extension.json`：扩展清单（`version: "1.5.0"`，`headerMenus` 菜单注册，`engines.eda` 版本范围）。
- `extension/dist/index.js`：宿主入口（`openPreflightPanel` 调 `eda.sys_IFrame.openIFrame` 打开 `/iframe/index.html`，iframe id `lceda-plan-panel`；`closePreflightPanel` 关闭面板）。
- `extension/iframe/core.js`：**唯一计算核心**（浏览器端 `window.LcedaPlanCore`；Node 端 `src/plan/load-core.js` 用 `vm` 原样加载这同一个文件，保证插件与 CLI 算法完全一致）。核心导出含 `planStackups`/`compareStackupOptions`、`classifyNet`、`calcMicrostrip`/`calcStripline` 等阻抗正反算、`parseJlcRuleConfig`、`processAudit`（P01–P10）、`planRuleGeneration`、`buildEdaRulePayload`、`boardAudit`（G01–G09 多边形几何覆盖）、`evaluatePlan`。
- `extension/iframe/ai.js`：可选 AI 模块（`window.LcedaPlanAI`），含 `chatCompletion`、`extractJson`、`validateActions`、`buildCommandPrompt`、`buildExplainPrompt`、设置存取与 Key 启停。
- `extension/iframe/app.js`：面板控制器（EDA API 读取、副本 `ensureCopy`/`deleteCopyAndBackToOrig`、规则 `applyRulesToEda`/`writeCurrentRulesVerified`/`restoreRulesCore`、多边形与几何缓存 `S._refCache`、定位与悬浮返回 `locateAuditLayer`/`showReturnFab`、6 页签渲染、AI 确认条交互）。
- `src/cli.js` 与 `bin/lceda-preflight.js`：CLI 参数解析与入口。
- `src/plan/run-plan.js` 与 `src/plan/load-core.js`：CLI `plan` 执行与 `core.js` 同源加载。
- `cases/`：3 个案例（各含 `input.json` 和 `expected.json`）与 `run-cases.mjs`。
- `test/`：11 个测试文件共 69 项单测（`npm test` = `node --test test/*.test.js`）。
- `scripts/run-e2e.mjs`：8 项离线 E2E 自检。
- `README.md` 与 `ACCEPTANCE.md`：面向用户与评委的中文说明与目标验收表（立项目标原文在 `ACCEPTANCE.md` 第 2 节一字未改保留）。
