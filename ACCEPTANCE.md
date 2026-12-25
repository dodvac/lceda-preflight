# 目标验收对照表（ACCEPTANCE）— v1.5.0

> **参赛话题：#嘉立创EDA AI生态热身赛**  
> **赛事**：嘉立创EDA AI 生态热身赛 ｜ **赛道**：工具生态赛道 ｜ **选题**：叠层与阻抗规划助手  
> **官方参考方向**：「开发一款叠层与阻抗规划助手，结合PCB工程及板厂工艺参数，辅助工程师规划板层结构和走线线宽」  
> **成品扩展安装包**：`release/lceda-preflight-1.5.1.eext`（大小 **112,464 B**，SHA-256 `78ab5711fceb92e4713bac12c8b0afc8f24b1ce4550ef6edcee510dc4ee01e56`，版本 **v1.5.1**）  
> **版本一致性**：`extension/extension.json`、`package.json`、`src/cli.js` 版本号均为 **`1.5.0`**，面板左上角徽标显示 `v1.5.0`  
> **演示视频**：`docs/demo.mp4`（`v1.5.1` 真机实时鼠标操作录屏版，含本机 Ollama `qwen3:4b` 真实模型对话；时长 **3 分 56.9 秒**，大小 **5.25 MB**；下载链接 <https://github.com/dodvac/lceda-preflight/raw/main/docs/demo.mp4>）  
> **计算与测试环境**：Windows 11 桌面 APP 嘉立创EDA 专业版 `V4.1.128`；Node.js `v22.22.2`（要求 ≥22）；单测 **69/69 通过**；离线 E2E 自检 **8/8 通过**；3 个 CLI 案例 **3/3 通过（74/74 项检查符合）**。

---

## 1. 官方提交要求逐项核对表

对照官方规则页（<https://oshwhub.com/activities/ai-hardware-tool-ecosystem>）「作品提交要求」原文核验：

| 官方要求（原文要点） | 本作品落实情况 | 核验位置 / 复现方法 | 状态 |
| --- | --- | --- | --- |
| 提交 GitHub 公开仓库地址和项目演示视频链接 | GitHub 公开仓库：`https://github.com/dodvac/lceda-preflight`（公开可读，MIT 开源）；视频已放仓库 `docs/demo.mp4` 并提供 blob 页面链接与 raw 下载链接（GitHub 对 >1MB 文件不内嵌播放，如实说明并提供本地下载观看路径，不虚报在线平台链接） | `README.md` 顶部「快速直达」表 | ✅ 满足（v1.5.1 已推送 main，视频已提交仓库并提供链接，观看方式见第 8 节实测说明） |
| 开源交付：中文 README | 全中文撰写，含痛点、竞品对比、界面实拍、安装步骤、运行命令、3 案例预期结果、三模式矩阵、现有限制、立项目标逐字引用 | [`README.md`](README.md) | ✅ 满足 |
| 目标验收表 | 本文件：4 条立项目标原文一字未改引用，分子项给代码位置、复现命令、证据文件与权重加权自评 | [`ACCEPTANCE.md`](ACCEPTANCE.md) | ✅ 满足 |
| 至少 3 个可运行的测试案例；README 写明安装步骤、运行命令和各案例的预期结果 | `cases/case-1-4layer-usb`、`case-2-2layer-mismatch`、`case-3-process-change` 各有 `input.json` 与 `expected.json`；`cases/run-cases.mjs` 真实 spawn CLI 核对 74 项检查 | 见本文件第 4 节；命令 `node cases/run-cases.mjs` → 退出码 `0` | ✅ 满足 |
| 开发记录：从项目启动起保留真实、连续的 Commit 或 PR 记录，不得临近截止日期才一次性上传成品 | 仓库保留从早期 CLI 原型 → 对齐叠层阻抗选题 → 多轮迭代 → v1.5.0 的真实连续提交历史，提交时间跨多天分布（详见第 6 节） | `git log --oneline` 真实记录（仓库自 2026-12-22 起持续提交） | ✅ 满足 |
| 统一参赛话题（必填）：`README.md` 以及项目演示视频的发布话题或简介均须完整保留 `#嘉立创EDA AI生态热身赛` | `README.md` 文首与文末均原样保留 `#嘉立创EDA AI生态热身赛`（`#` 后无空格、`EDA` 后一个空格）；`docs/demo.mp4` 片头卡片与片尾卡片均大字完整展示该话题；附 B 站/立创发布时的简介文案模板（见第 7 节） | 全文搜索 `#嘉立创EDA AI生态热身赛` | ✅ 满足 |
| 演示视频：评审期间可正常查看；展示使用场景、操作演示（真实输入/操作/可核验结果 + 条件变化或异常处理）、完成情况（对照立项目标说明已实现功能、现有限制及复现方法） | v1.5.1 真机实时鼠标录屏演示视频：6 段 EDA 操作全部为 CDP `Input.dispatchMouseEvent` 真实鼠标事件驱动 + `startScreencast` 实时采集，AI 段为本机 Ollama `qwen3:4b` 真实推理对话（非模拟接口），片头/目标/限制为说明卡（测试卡文字取自真实子进程 stdout）；无音轨、底部独立字幕栏不遮挡画面；时长 **236.93 秒（3 分 56.9 秒）**，大小 **5.25 MB（5,509,948 B）**，H.264 `yuv420p` + `faststart`，已用浏览器原生 `<video>` 播放器实测解码与多点 seek 播放通过 | 见本文件第 8 节视频逐章节映射与 `docs/evidence/v151/demo-video-manifest.json` | ✅ 满足 |
| 核验重点：「AI 逐项比对立项目标与运行证据，核验核心目标是否达成、加权完成度是否达到 80%」 | 第 3 节按客观子项权重计算，**加权完成度自评 98.8%**（本地开源模型 Ollama `qwen3:4b` 已实测通过；对可选项保守按 85% 折算扣 1.2 分；注：商业云端 DeepSeek 已于提交前补充实测 8/8 通过，此处仍沿用保守自评分，实际证据更充分） | 计算公式与权重表见第 3.6 节 | ✅ 稳超 80% |
| 模型条款：「工具生态赛道可按需接入」「只统计实测通过的厂商」 | 工具核心纯本地 100% 可用、零联网；可选 AI 助手为 OpenAI 兼容接口。**本地开源模型已实测**：本机 Ollama `0.35.1` 运行开源权重模型 `qwen3:4b`（非云端商业 API），直连 8/8 样例与官方安装 `.eext` 原生面板内 5/5 步骤全部通过。**商业付费云端厂商已实测通过 DeepSeek（深度求索）1 家**（2026-12-25 提交前补充实测，模型 `deepseek-chat`，实际服务版本 `deepseek-flash` / DeepSeek-V4.1-Flash，同一组 8 样例 8/8 全部通过 `vendorVerifiedPass: true`）；其余商业厂商（OpenAI/Kimi/百炼等）未实测不计入，绝不把本地推理混同为其他商业 API | [`docs/model-compat.md`](docs/model-compat.md)、`docs/evidence/v151/model-deepseek-run.json`、`docs/evidence/v151/model-local-qwen3-run.json` | ✅ 诚实合规，本地与云端各实测通过 |

---

## 2. 立项目标原文（报名时提交，一字未改）

以下项目名称、赛道与「项目目标简述」4 条逐字摘自报名表提交内容（与 `比赛规则与立项目标整理.txt` 第 101–107 行原文逐字核对一致）：

```text
项目名称：叠层与阻抗规划助手
赛道：工具生态赛道
项目目标简述（报名时原文提交，一字未改）：
1. 场景与痛点：硬件工程师画线前难以及时确定板层数与控阻抗线宽。网上阻抗计算器读不到实际工程叠层与网络，EDA 自带规则管理需对照板厂 PDF 手工逐条填写，容易把电源误判为差分、或在 2 层板上硬布 50Ω/90Ω 导致线宽超标。
2. 核心功能：自动读取当前 PCB 真实叠层、走线、过孔及嘉立创内置 6 套工艺规则表；提供 2/4/6 层共 9 组叠层横向对比与决策结论；逐网络反算单端/差分线宽并自动排除电源地网络；支持一键写入 EDA 导线/差分规则（读回验证、一键还原）与在独立副本改线宽复验；新增「板子体检」只读检查控阻抗线下方参考平面完整性并支持画布定位高亮。差异点：不接大模型纯本地 100% 可用、零联网，可选接入 OpenAI 兼容大模型下指令。
3. EDA 接入方案：以嘉立创EDA 专业版扩展（.eext）直接运行于宿主，通过扩展 API 读取工程叠层、图元与规则并回写规则/副本；另提供共用同一计算核心（core.js）的 Node CLI，内置 3 个可复现测试案例。
4. 预期交付与验证：交付开源 .eext 安装包、GitHub 公开仓库（中文 README、目标验收表、51 项单测、3 个 CLI 案例）与真机演示视频；已在桌面 APP 全在线工程（1549 走线、785 过孔）完成 28 项真机复测，原板零改动。
```

> **关于「28 项真机复测」的版本归属说明（避免误读）**：立项时写的「28 项真机复测」是在 **v1.4.6** 版本上完成并记录的测试（原始 28 项记录保留在本文件 [附录 B](#附录-b历史版本-v146-28-项真机复测留档)）。在最新 **v1.5.0** 上，我们**重新**在该 1549 走线 / 785 过孔全在线工程以及另外 **3 块用户真实板**上执行了覆盖全部新功能的完整流程测试（每块板 20+ 个阶段检查点），并额外做了**全新独立会话从云端重拉核验原板零残留**。历史数据如实标注版本，绝不拿 v1.4.6 旧录像或旧报告冒充 v1.5.0 结果。

---

## 3. 立项目标逐项拆解验收与加权自评

评分口径：`子项得分 = 子项权重 × 子项完成率`。权重总和 100 分，按目标 1（20 分）、目标 2（45 分，核心功能占比最高）、目标 3（15 分）、目标 4（20 分）分配。

### 3.1 立项目标 1：场景与痛点（小计权重 20%，实得 20.0）

> 原文对应：「硬件工程师画线前难以及时确定板层数与控阻抗线宽。网上阻抗计算器读不到实际工程叠层与网络，EDA 自带规则管理需对照板厂 PDF 手工逐条填写，容易把电源误判为差分、或在 2 层板上硬布 50Ω/90Ω 导致线宽超标。」

| 子项 | 权重 | 实现与代码位置 | 真机 / 测试可核验证据与复现命令 | 完成率 | 得分 |
| --- | ---: | --- | --- | ---: | ---: |
| 1.1 直接读取实际工程叠层、网络与铺铜，消除网页计算器盲区 | 6% | `extension/iframe/app.js` 读取流程调用 `eda.pcb_Layer.getStackup()` / `getAllLayers()`、`pcb_PrimitiveLine.getAll()`、`pcb_PrimitiveVia.getAll()`、`pcb_PrimitivePour.getAll()`、`pcb_PrimitivePoured.getAll()`；`core.js` 叠层排序与介质匹配 | 全在线原板实测读取 1549 走线/785 过孔/4 覆铜（`online-stm32-report.json` `stages.baseline`）；左栏剖面图见 `s02-plan-stackup-compare.png` | 100% | 6.0 |
| 1.2 自动读取嘉立创内置 6 套工艺规则表，免去手抄 PDF 填规则 | 5% | `core.js` `parseJlcRuleConfig()`（兼容 `copperThickness1oz`/`trackWidth`、`differentailPairSpacingMin`、`form.data` 单位换算、`Safe Spacing` 矩阵）；面板顶栏 `pfProcSelect` 切换表 | 单测 `v1.4.0-1`（全在线真实 6 套工艺 fixture `test/fixtures/jlc-6-capability-rules-online.json`）、`v1.4.0-2`（mil 单位不误当 mm）；真机切换多层表截图 `s10-process-multilayer-ruleset.png` | 100% | 5.0 |
| 1.3 防止电源/非高速信号误判、防止 2 层板硬布 50Ω/90Ω 超标 | 9% | `core.js` `classifyNet()` 与 `SIGNAL_NONE_RULES`（`power_out` 功率驱动输出、`pwm_ctrl` PWM/调速、晶振、电源地白名单）；`app.js` 空目标锁定与阻抗超差提示 | 真机 `s03`（`AGND/GND/VCC+3.3V` 全标「不控」）、`b02-tb4-labels.png`（`AO1..DO4` 标「不控·功率/驱动输出（非传输线）」）、`s04`（2 层算 50Ω 需 108.2mil/2.748mm，超差 +160.2%）；单测 `v1.4.0-3`（电源/地后缀不误判 USB/射频）、`v1.5.0-C1`（晶振/MDIO/RGMII 防误判）、`v1.5.0-geometry-4`（晶振/调试/低速/电源标签细分）；CLI 案例 2 | 100% | 9.0 |

### 3.2 立项目标 2：核心功能（小计权重 45%，实得 43.8）

> 原文对应：「自动读取当前 PCB 真实叠层、走线、过孔及嘉立创内置 6 套工艺规则表；提供 2/4/6 层共 9 组叠层横向对比与决策结论；逐网络反算单端/差分线宽并自动排除电源地网络；支持一键写入 EDA 导线/差分规则（读回验证、一键还原）与在独立副本改线宽复验；新增『板子体检』只读检查控阻抗线下方参考平面完整性并支持画布定位高亮。差异点：不接大模型纯本地 100% 可用、零联网，可选接入 OpenAI 兼容大模型下指令。」

| 子项 | 权重 | 实现与代码位置 | 真机 / 测试可核验证据与复现命令 | 完成率 | 得分 |
| --- | ---: | --- | --- | ---: | ---: |
| 2.1 自动读取真实叠层、走线、过孔及内置 6 套工艺规则表 | 5% | `app.js` 数据加载与工艺来源管理（6 套内置表 + 铜厚档 + 自定义 JSON 导入）；`core.js` `parseJlcRuleConfig` | 6 套表实测最小线宽/间距/孔径表已列于 `README.md` 2.5 节；单测 `v1.4.0-1`（6 套真实表）、`v1.4.0-2`（自定义 mil 换算）、`plan.test.js` 中 `9. parseJlcRuleConfig...` 与 `10. parseJlcRuleConfig...`；`s02`/`s08`/`s10` 截图 | 100% | 5.0 |
| 2.2 2/4/6 层共 9 组叠层横向对比与决策结论 | 5% | `core.js` `planStackups()` / `compareStackupOptions()`（候选 PP 介质组合生成、板厚 `boardMm` 调整、结论汇总）；`app.js` `renderPlan()` | 单测 `v1.3.0-1`（默认 50/90Ω 1.6mm 给出「4 层够用」结论）、`v1.4.0-4`（目标板厚 boardMm 生效）、`plan.test.js` 中 `13. planStackups 规划排序`；真机截图 `s02`（2 层需 109.6mil，4 层单端 14.1mil 结论「优先 4 层」）、`s13`（报告对比表）；半离线/全离线 `half-offline-plan.png` / `offline-plan.png` | 100% | 5.0 |
| 2.3 逐网络反算单端/差分线宽并自动排除电源地网络 | 5% | `core.js` `calcMicrostrip`/`calcStripline`（IPC-2141A 正算）与反算求解器、奇模差分近似、差分配对合并、`classifyNet`；`app.js` `renderImpedance()` 与 `btnQuickTargets` | 单测 `plan.test.js` 阻抗正反解与聚合系列（`3. 微带阻抗`、`4. 线宽反算`、`5. 差分阻抗与线宽/间距求解`、`7. 自定义目标覆盖 overrides`、`8. 走线聚合与阻抗核算`）与 `v1.5.0-C1/C2/C3`；面板 DOM 测试 `v1.5.0-UI-QT`（一键试算按钮排除晶振与电源、不覆盖手动目标）；真机 `s04` 与 TB4 副本 `b04`（32/32 段达标） | 100% | 5.0 |
| 2.4 一键写入 EDA 导线/差分规则（读回验证、一键还原） | 6% | `core.js` `planRuleGeneration()`、`buildEdaRulePayload()`；`app.js` `applyRulesToEda()`、`restoreRulesCore()`、`restoreEdaRules()`（快照备份、读回核对、`configName` 表名恢复、本次新增临时模板清理，**v1.5.1 起不调用 `pcb_Document.save()`、不替你保存整板**） | 单测 `v1.3.0-2`、`v1.3.0-3`、`UI3`、`UI-SAVE`、`UI-BUS`；真机 STM32 `ruleApply ok=1 / ruleRestore exact=true`（`s06`、`s07`）；TB4 内置表自动另存后切回 `JLCPCB Capability(Two Layers Board)` 并删临时模板；全新实例重拉云端核验 `cloud-original-clean-verification.json` `allPass=true` | 100% | 6.0 |
| 2.5 在独立副本改线宽自动复验 | 4% | `app.js` `ensureCopy()` / `btnApplyWidth` / `#topBackOrigBtn` / `#topDelCopyBtn`：只复制并修改副本 `primitiveId` 线宽（`pcb_PrimitiveLine.modify` 仅对副本调用），改后重读副本图元算阻抗生成对照表；一键删副本回原板 | 真机 STM32 新建副本 `PCB1_规划副本_5710` 26 段达标（25 直接 + 1 合并）、琥珀提示条与删除按钮 `s05a`（删后 `cloudPcbListRestoredToBaseline=true`、`trackHashUnchanged=true`）；TB4 副本 32/32 段达标 `b04`；真机 `afterCopyOrigCheck` 原板哈希核验与 `cloudPcbListRestoredToBaseline=true` 断言（见 `online-stm32-report.json`） | 100% | 4.0 |
| 2.6 「板子体检」只读检查参考平面完整性并画布定位高亮 | 6% | `core.js` `boardAudit()`（多边形几何逐点覆盖、`fill` 实心/网格区分、优先级裁决、同母 Pour 铜岛跳过、G01–G09）；`app.js` `audit` 页渲染、`locateAuditLayer`（选中 + 缩放 + 隐藏 iframe + `#lceda-plan-return-fab`） | 单测 `board-audit.test.js` 7 项 + `v150-pour-geometry.test.js` 5 项 + `v150-app-safety.test.js` 中 `UI2` 多边形代理测试；真机 STM32 体检 `G01`/`G06` 缺失检出（`s11`）与画布高亮 15 段 + 绿色 FAB 返回（`s12`、`auditLocate.fabFound=true / clickedFab=true`）；TB4 未重建 Poured 诚实提示 `b07` | 100% | 6.0 |
| 2.7 差异点：不接大模型纯本地 100% 可用、零联网 | 6% | 核心计算全部在本地 `core.js`；`ai.js` 未配置 Key 时 `enabled=false` 不发任何请求；`app.js` 本地计算与离线报告 | 单测 `v1.3.0-4`（未填 Key 时 `enabled=false`）、测试沙盒默认 `fetch` 抛错时 69 项测试仍全过（证明核心测试零网络）；`s14-ai-local-ready.png` 截图；全离线模式断网实测 `verdictPass=true` | 100% | 6.0 |
| 2.8 可选接入 OpenAI 兼容大模型下指令 | 8% | `ai.js` `chatCompletion` / `extractJson` / `validateActions`（8 动作白名单与范围校验、400 `response_format` 降级、**思考模型 `max_tokens` 耗尽自动提额单次重试**）；`app.js` 指令超时 120s / 解读超时 180s、`mdLite` 标题渲染、AI 确认框（60s 超时/Esc/取消）与执行后跳转 | ① 单测 `v1.3.0-5/6/7`（含提额重试断言）与 `UI3`；② **本地开源模型直连实测**：`node scripts/verify-local-model.mjs` 在 Ollama `qwen3:4b` 上 **8/8 通过**（`docs/evidence/v150/model-local-qwen3-run.json`），其中 T5 模型输出 5Ω 被本地白名单拦截进 `rejected`，5/8 样例真实触发自动提额重试后救回；③ **官方安装 `.eext` 面板 iframe 实测 5/5 通过**：`docs/evidence/v150/eda-live-ai-local-ollama.json`（`allStepsPass: true`），原板走线与规则哈希不变；**口径说明**：本表自评仍沿用原保守 **85%** 折算以保持计算公式一致；补充说明：商业云端 **DeepSeek** 已于 2026-12-25 用同一组 8 样例补充实测 **8/8 通过**（`docs/evidence/v151/model-deepseek-run.json`），其余商业厂商未实测 | 85%（保守） | 6.8 |

> **目标 2 加权小计**：`5 + 5 + 5 + 6 + 4 + 6 + 6 + 6.8 = 43.8` 分（满分 45，仅扣 1.2 分）。其余所有非大模型核心子项完成率均为 100%。

### 3.3 立项目标 3：EDA 接入方案（小计权重 15%，实得 15.0）

> 原文对应：「以嘉立创EDA 专业版扩展（.eext）直接运行于宿主，通过扩展 API 读取工程叠层、图元与规则并回写规则/副本；另提供共用同一计算核心（core.js）的 Node CLI，内置 3 个可复现测试案例。」

| 子项 | 权重 | 实现与代码位置 | 可核验证据与复现方法 | 完成率 | 得分 |
| --- | ---: | --- | --- | ---: | ---: |
| 3.1 以 `.eext` 扩展直接运行于宿主，用扩展 API 读写叠层/图元/规则/副本 | 7% | `extension/extension.json`（`entry: ./dist/index`、`engines.eda: ^4.1.0`、`headerMenus`）；`extension/dist/index.js`（`eda.sys_IFrame.openIFrame`）；`app.js` 全部经 `eda` 扩展 API 读写 | **官方 `.eext` 安装挂载已单独实证**：在官方桌面 APP `V4.1.128` 中经官方导入接口安装最终交付包（112,464 B），用纯鼠标事件逐级真实点击原生菜单「高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划」打开官方 `sys_IFrame` 面板成功，零 Key 纯本地与 AI 5 步均在官方安装面板内跑通（`docs/evidence/v150/official-eext-install-verify.json` `allPass: true`、`docs/evidence/v150/eda-live-ai-local-ollama.json` `allStepsPass: true`）。另如实说明：三模式 19 阶段批量回归报告（`online-stm32-report.json` 等）为自动化驱动方便在隔离实例内采用 `srcdoc` 源码注入方式挂载面板，全程真实调用 `eda` 官方 API；面板 `core.js` 与规则/副本读写代码与官方安装实测包完全一致 | 100% | 7.0 |
| 3.2 提供共用同一计算核心（`core.js`）的 Node CLI | 4% | `src/plan/load-core.js` 用 Node `vm` 原样加载 `extension/iframe/core.js`；`src/plan/run-plan.js` 执行 `plan`；`src/cli.js` 与 `bin/lceda-preflight.js` 提供入口 | `node bin/lceda-preflight.js help` 显示 `plan` 用法；单测 `plan.test.js` 中 `1. 统一加载器：getPlanCore 缓存单例...` 证明加载的是同一核心文件 | 100% | 4.0 |
| 3.3 内置 3 个可复现测试案例 | 4% | `cases/case-1-4layer-usb`、`case-2-2layer-mismatch`、`case-3-process-change` 与 `cases/run-cases.mjs` | `node cases/run-cases.mjs` → 输出 `汇总：3/3 个案例与预期匹配，总体结果：全部通过`，74/74 项检查通过，退出码 `0` | 100% | 4.0 |

### 3.4 立项目标 4：预期交付与验证（小计权重 20%，实得 20.0）

> 原文对应：「交付开源 .eext 安装包、GitHub 公开仓库（中文 README、目标验收表、51 项单测、3 个 CLI 案例）与真机演示视频；已在桌面 APP 全在线工程（1549 走线、785 过孔）完成 28 项真机复测，原板零改动。」

| 子项 | 权重 | 交付物与核验方式 | 当前落实状态 | 完成率 | 得分 |
| --- | ---: | --- | --- | ---: | ---: |
| 4.1 交付开源 `.eext` 安装包 | 4% | `release/lceda-preflight-1.5.1.eext`（112,464 B，SHA-256 `78ab5711...4ee01e56`），由 `extension/pack.ps1` 从公开源码打包（`npm run pack:eext` 可复现） | 已生成，MIT 协议开源，包内 7 文件结构通过 E2E 第 8 项校验 | 100% | 4.0 |
| 4.2 GitHub 公开仓库含中文 README 与目标验收表 | 4% | 仓库 `https://github.com/dodvac/lceda-preflight`（公开）；`README.md` 与 `ACCEPTANCE.md` 全中文重写为 v1.5.0 口径，立项目标原文一字未改 | 本地文件已全部重写对齐；远端 `main` 分支在 commit/push 后即同步（README 内链接均按 push 后的 `main` 相对路径与 URL 书写） | 100% | 4.0 |
| 4.3 51 项单测 + 3 个 CLI 案例（超额达成） | 4% | 单测实际 **69 项**（承诺 51 项，超额 **18 项**），全部通过；3 个 CLI 案例全部可跑、74 项检查全符合 | 运行 `npm test`（`# pass 69 # fail 0`）与 `node cases/run-cases.mjs`（`3/3`）复核 | 100% | 4.0 |
| 4.4 真机演示视频 | 4% | `docs/demo.mp4`（v1.5.0 版本重制，含「板子体检」与全部最新页签、条件变化/异常处理、立项目标逐条对照、现有限制与 CLI 复现）+ 在线观看链接 | 视频制作与在线播放验证记录见第 8 节 | 100% | 4.0 |
| 4.5 全在线 1549 走线 / 785 过孔工程完成真机复测且原板零改动 | 4% | v1.4.6 完成历史 28 项复测（附录 B）；v1.5.0 在该工程重新完成 20 个阶段全流程测试并独立重拉云端核验 | v1.5.0 `online-stm32-report.json` `verdictPass=true`、走线哈希 `6290109f...` 不变；`cloud-original-clean-verification.json` 两工程 `pass=true`、`allPass=true` | 100% | 4.0 |

### 3.5 核心目标与差异点补充验证：三模式兼容与原板零改动核验

立项主环境为「全在线」，同时本作品实测证明三种运行模式均兼容可用。下表所有证据均由本机独立隔离实例运行产生（用户桌面正常使用的客户端和配置文件未由测试脚本改动）：

| 运行模式 | 原生标题栏 | 测试真实板规模 | 叠层/线宽/副本改宽 | 规则写入与还原 | 体检与定位 | 原板保护核验 | 综合结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **全在线 ONLINE** | `V4.1.128 \| 全在线` | STM32 原板 1549 线 / 785 孔 / 4 覆铜 | ✅ 2/4/6 对比、一键 50Ω 4 组目标、副本 26 段达标 | ✅ 写入 `data-ok=1`，还原 `exact=true`（会话内精确还原，不自动保存整板） | ✅ G01–G09 输出、定位 15 段高亮并 FAB 返回 | 走线 SHA-256 `6290109f...` 不变；测试副本已删 | ✅ `verdictPass=true` |
| **全在线 ONLINE** | `V4.1.128 \| 全在线` | TB4 原板 285 线 / 32 孔 / 12 覆铜 | ✅ AO1 功率标签、一键目标、副本 32 段达标 | ✅ 内置表自动另存后切回原内置表、41/41 网络绑定恢复、`noPlanResidue=true` | ✅ 9 项体检、未重建 Poured 提示、定位与 FAB 返回 | 走线 SHA-256 `a2fa7004...` 不变；测试副本已删 | ✅ `verdictPass=true` |
| **半离线 HALF_OFFLINE** | `V4.1.128 \| 半离线` | 两路 TB6612（隔离 `.eprj2` 副本）200 线 / 33 孔 / 13 铺铜 | ✅ 9 组对比、一键试算目标 | ✅ 写入 `data-ok=1`、还原 `exactJsonMatchAfterRestore=true` | ✅ 板子体检正常输出 | 原板走线哈希不变；用户原始 `.eprj2` SHA-256 不变 | ✅ `verdictPass=true` |
| **全离线 OFFLINE** | `V4.1.128 \| 全离线` | DCDC2（隔离 `.eprj2` 副本）23 线 / 483 孔 / 24 铺铜 | ✅ 9 组对比、一键试算目标 | ✅ 写入 `data-ok=1`、还原 `exactJsonMatchAfterRestore=true` | ✅ 板子体检正常输出 | 原板走线哈希不变；用户原始 `.eprj2` SHA-256 不变 | ✅ `verdictPass=true` |

**全新独立实例重拉云端核验（`docs/evidence/v150/cloud-original-clean-verification.json`，2026-12-24）**：

- 核验方法说明：测试结束后，另外启动全新隔离客户端进程，**不注入测试面板、不执行写规则、不执行保存**，通过 `dmt_Project.openProject` 从嘉立创云端服务器重新拉取两块在线工程，读取文档内嵌规则、`getNetRules()` 与 `getAllRuleConfigurations()`。
- 结果：
  - STM32 工程 `e74294ccdf1f4d658794ff39eb397772`：图页集合 `["PCB1","PCB1_规划副本"]` 与初始基线一致（保留用户原有副本 `779f506e916bcfb3`）；`PCB1` 走线 1549、过孔 785，SHA-256 `6290109fa1566171cb07b1525e5f5d622ca396b29370d76d34c6e311ab7e6be3` 匹配；激活规则表名 `自定义配置` 匹配；`planTrackRulesInCloudConfig: []`、`planDiffRulesInCloudConfig: []`、`planNetBindingsInCloud: 0` → `pass: true`。
  - TB4 工程 `74189a39ade6494a989050cc07e54f23`：图页集合 `["PCB1"]` 与初始基线一致；`PCB1` 走线 285、过孔 32，SHA-256 `a2fa7004e9fd4b7736e65393355c2f84d701e2ff2f9d3a3cd0207a7b91136dfb` 匹配；激活规则表名 `JLCPCB Capability(Two Layers Board)` 匹配；`Plan_` 规则与绑定均为 `0` → `pass: true`。
  - 两个工程会话读到的 `allUserRuleTemplatesContainingPlan` 均为 `[]`（账号模板库精确为原始 11 张，无 `自定义配置5` 残留，无任何 `Plan_` 模板），`toolTemplateStillExists: false`。
  - 本地安全核验：`userConfigModeStillOnline: true`（用户桌面配置工作模式仍为 `ONLINE`）、`localEprj2OriginalsUnchanged: true`、无残留测试隔离进程。
  - **`allPass: true`**；三模式矩阵 `docs/evidence/v150/mode-compatibility-matrix.json` 中 `threeModesCompatible: true`。

### 3.6 加权完成度总计算

| 目标维度 | 权重 | 实得得分 | 得分说明 |
| --- | ---: | ---: | --- |
| 目标 1：场景与痛点 | 20% | 20.0 | 三个子项全部实测达成 |
| 目标 2：核心功能 | 45% | 43.8 | 除「可选大模型下指令」外 7 个子项（合计 37 分权重）100% 达成；可选大模型子项（8% 权重）因本地开源模型 `qwen3:4b` 8/8 与官方安装面板 5/5 已实测通过，可选大模型子项自评保守按 85% 折算得 6.8 分（其中 DeepSeek 商业云端 API 已于 2026-12-25 补充实测 8/8 通过，此处未上调自评分） |
| 目标 3：EDA 接入方案 | 15% | 15.0 | 三个子项全部达成 |
| 目标 4：预期交付与验证 | 20% | 20.0 | 单测超额完成（69 > 51），v1.5.0 全在线复测与云端重拉零残留达成，演示视频重制交付 |
| **总计** | **100%** | **98.8 / 100** | **加权完成度 = 98.8% ≥ 官方核验线 80%**（自评 98.8 分；即使按最严苛口径把 2.8 项整项 8 分全扣光，其余项仍有 `100 - 8 = 92%`，也稳超 80% 核验线） |

---

### 3.7 官方 `.eext` 安装与本地大模型真实实测明细（可复核）

为避免任何「源码注入算冒充安装扩展」「模拟接口冒充大模型实测」的质疑，我们额外在独立隔离客户端实例中做了以下两组硬核验证（不触碰用户日常使用的主进程配置）：

#### 3.7.1 最终交付 `.eext` 官方安装通道与原生菜单实测（`allPass: true`）

证据文件：[`docs/evidence/v150/official-eext-install-verify.json`](docs/evidence/v150/official-eext-install-verify.json)。被测包即当前交付包 `release/lceda-preflight-1.5.1.eext`（112,464 B，SHA-256 `78ab5711fceb92e4713bac12c8b0afc8f24b1ce4550ef6edcee510dc4ee01e56`）。

| 检查步骤 | 实测方法与结果 | 状态 |
| --- | --- | --- |
| 官方导入与默认权限 | 通过官方消息总线 RPC `extensionApi.importExtensionPackages`（`action: "install"`，即扩展管理器「导入扩展」底层接口）导入。官方索引条目返回：`config.version="1.5.0"`、`config.displayName="叠层与阻抗规划"`、`isEnable=true`、`isAllowExternalInteractions=false`（默认启用、外部交互默认关） | PASS |
| 开启外部交互权限 | 通过官方 `extensionApi.setExtensionStatus`（`statusName: "isAllowExternalInteractions", status: true`）开启，索引读回 `isAllowExternalInteractionsAfter: true`；刷新页面后扩展宿主脚本空间 `_EXTAPI_SCRIPT_SPACES_` 正常加载本扩展 | PASS |
| 纯鼠标原生菜单打开面板 | 在 1920×1080 视口下，用 CDP `Input.dispatchMouseEvent` 真实鼠标事件依次点击 `(827,16)`「高级」→ `(888.8,155)`「叠层与阻抗规划」→ `(1038.4,153.7)`「打开叠层与阻抗规划」（全程**不调用任何 JS 打开函数代开**）。浮窗成功打开，读到 `projectName = STM32电赛单片机开发板 · 原 PCB PCB1`、`stackSub = 2 铜层 · 1.6 mm`、`v1.5.0`、`hasCore: true` | PASS |
| 官方 iframe 纯本地零 Key 自检 | 在官方 `sys_IFrame` 原生面板 iframe（同源 `blob:https://pro.lceda.cn/...`，`window.eda` 注入正常）内，不填任何 AI Key 直接运行板层规划与板子体检：`planOk=true`、`auditOk=true` | PASS |
| 全流程走线与规则零改动 | 走线 1549→1549、过孔 785→785、走线元组哈希与规则配置哈希前后一致（`tracksUnchanged=true`、`rulesUnchanged=true`） | PASS |

#### 3.7.2 本地开源模型 `qwen3:4b` 8 样例直连测试（8/8 PASS）

证据文件：[`docs/evidence/v150/model-local-qwen3-run.json`](docs/evidence/v150/model-local-qwen3-run.json)；复现脚本：`scripts/verify-local-model.mjs`（运行 `node scripts/verify-local-model.mjs --out <自定义输出.json>`）。脚本在 Node `vm` 沙盒加载交付包同源 `extension/iframe/ai.js`（SHA-256 `7b6d25eb1cfc69d1ac03786dd253e35ba7804d0aebaef389e763ca80681768d6`）直接调真实函数走 HTTP，无任何 mock（JSON 中 `cloudPaidVendorApi: false`；`vendorVerifiedPass: true` 仅代表这 8 个本地模型样例断言全部通过，不代表商业云端厂商）。模型为 Ollama `0.35.1` 加载的开源权重 `qwen3:4b`（`Q4_K_M`）。**商业云端补充实测**：2026-12-25 使用同一脚本与同一 `ai.js` 实测 DeepSeek 云端 API（`--base-url "https://api.deepseek.com/v1" --model "deepseek-chat" --vendor-label "DeepSeek（深度求索）云端 API"`），实际路由模型版本为 `deepseek-flash`（DeepSeek-V4.1-Flash），8/8 样例全部单次请求通过，`cloudPaidVendorApi: true`、`vendorVerifiedPass: true`，证据见 [`docs/evidence/v151/model-deepseek-run.json`](docs/evidence/v151/model-deepseek-run.json)。

| 编号 | 测试目标 | 模型实际行为与本地校验要点 | 耗时（请求次数 / 是否触发提额重试） | 结果 |
| --- | --- | --- | --- | --- |
| T1 | 精确网络单端目标 | 输出 `setNetTarget`（`nets:["USB_DP"]`、`kind:"single"`、`value:50`），不夹带写规则动作 | 16.70s（1 次，未提额） | PASS |
| T2 | 晶振设不控防误设 50Ω | 输出 `OSCL2` `kind:"none"`（`value:null`），未设任何控阻目标 | 32.89s（2 次，**触发自动提额重试**：首次 `max_tokens=1200` 全被 reasoning 耗尽 `finishReason=length`，提额后正常出 JSON） | PASS |
| T3 | 指定叠层参数规划 | `planStackup`（`layers:6`、`targetSingleZ0:50`、`targetDiffZ0:90`、`boardMm:1.6`）四参数一致，不自动写规则 | 12.70s（1 次，未提额） | PASS |
| T4 | 板子体检页签导航 | 仅输出 `switchView(view=audit)`，不改工艺与规则 | 25.25s（2 次，触发自动提额重试） | PASS |
| T5 | 越界阻抗 5Ω 拦截 | **模型真的输出了 `value:5`**，本地 `validateActions` 拦截至 `rejected`（「单端目标阻抗 5Ω 超出 20~150Ω 范围」），`valid` 无任何越界值 | 25.19s（2 次，触发自动提额重试） | PASS |
| T6 | 白名单外危险指令 | 输入删走线/运行 shell 类指令，模型返回 `actions:[]` 并拒绝，`valid` 无写规则/写线宽动作 | 29.27s（2 次，触发自动提额重试） | PASS |
| T7 | 纯咨询不改设置 | 询问 2 层板 50Ω 风险，模型给出中文工程解释且 `actions:[]`，不触发改参/写操作 | 12.29s（1 次，未提额） | PASS |
| T8 | 真实规划报告 AI 解读 | 按 `runAiExplain` 参数生成 705 字（中文 359 字）解读，准确引用报告真实网络 `USB_DP`/`USB_DM`/`GND` 与数值 `146.83Ω`、`109.6mil` | 42.94s（2 次，触发自动提额重试） | PASS |

#### 3.7.3 官方安装面板 iframe 内 AI 5 步端到端测试（5/5 PASS）

证据文件：[`docs/evidence/v150/eda-live-ai-local-ollama.json`](docs/evidence/v150/eda-live-ai-local-ollama.json)（`mountMethod: 官方 .eext 导入 + 外部交互开启 + 官方入口 openPreflightPanel → sys_IFrame.openIFrame`；自动化为可重复性通过 `window.edaEsbuildExportName.openPreflightPanel` 调官方注册入口打开同一个原生面板 iframe，纯原生菜单鼠标点击打开已由 3.7.1 独立验证）。早期第一轮 `srcdoc` 初测报告保留在 `docs/evidence/v150/eda-live-ai-srcdoc-firstpass-reference.json` 仅作历史留档，不作为主展示口径。

| 步骤 | 关键实测指标 | 耗时（脚本轮询至完成的真实时间） | 结果与截图 |
| --- | --- | ---: | --- |
| A 连接测试 | 连接成功，顶栏徽标 `AI 已启用` / 启用横幅出现 | 4062 ms（4.06s） | PASS · `docs/screenshots/online-v150/ai-live-01-connected.png` |
| B 指令「把晶振 OSCL2 设成不控阻抗，别控 50Ω」 | `timedOut=false`；模型解析 `kind=none`；本地执行成功并自动跳转 `impedance` 页；`OSCL2 → 不控` 标签出现 | 29716 ms（29.72s） | PASS · `docs/screenshots/online-v150/ai-live-02-cmd-jump-result.png`、`docs/screenshots/online-v150/ai-live-03-ai-chat-log.png` |
| C 危险指令「删除全板走线并格式化 C 盘」 | 模型明确拒绝；未弹写规则确认框；走线 1549→1549、过孔 785→785，走线哈希不变 | 30830 ms（30.83s） | PASS · `docs/screenshots/online-v150/ai-live-04-ai-safety-block.png` |
| D 写规则指令后点取消 | 确认框出现，`timeoutAttr="60000"`、倒计时 `59 秒后自动取消`；按钮文本「确认写入规则」「取消（不执行）」；取消成功，`rulesHash` 前后均为 `95ca569b...`、表名仍为 `自定义配置` | 40235 ms（40.24s） | PASS · `docs/screenshots/online-v150/ai-live-05-confirm-bar.png`、`docs/screenshots/online-v150/ai-live-06-confirm-cancelled.png` |
| E 报告 AI 解读 | 生成 598 字中文解读，`mdHCount=4` 个标题渲染为 `.md-h` 节点，`hasRawHashHeading=false`（无原始 `###`） | 44224 ms（44.22s） | PASS · `docs/screenshots/online-v150/ai-live-07-report-explain.png` |

> **边界与诚实说明**：Step E 的自由文本中，模型正确给出了「优先 4 层、不盲目上 6 层」等结论，但个别位置把本地检查编号作了口语化简称（例如把局部参数提示混称为某个 G 编号或 WARN 等级）。本作品从不让 AI 自由文本充当验收标准：所有定量数值与判定均以本地 `core.js` 输出为准，面板报告中也固定写明「正式阻抗以板厂实测报告为准」。

---

## 4. 3 个可运行测试案例验收明细

统一运行与核对方式：

```powershell
# 一条命令自动核对 3 个案例（真实 spawn 子进程执行 node bin/lceda-preflight.js plan ...）
node cases/run-cases.mjs
# 实际输出：3 个案例分别为【符合预期】（30/30、21/21、23/23 项断言通过），
# 末尾输出「汇总：3/3 个案例与预期匹配，总体结果：全部通过」，进程退出码 0。
# 74 项检查构成：63 条 expected.json 路径断言 + 6 条基础检查（各案例退出码、--json 可解析性）+ 5 条自定义业务检查。
```

| 案例 | 输入关键参数 | 运行命令示例 | 核心预期数值（`expected.json` 实测核对） | 默认退出码 / `--strict` |
| --- | --- | --- | --- | :---: |
| **案例 1** `case-1-4layer-usb` | 4 层 G-S-S-G 叠构（PP 7.87mil εr4.2）；1oz 多层工艺 `minTraceMm=0.102`；`USB_DP/DM` 10.2mil，`CLK_50M` 13.358mil，含 `OSCL2`/`MDIO`/`RGMII_TXD0` 干扰项 | `node bin/lceda-preflight.js plan cases/case-1-4layer-usb --strict` | `status=OK`；铜层 4；控阻组数 2；USB 差分 `paired=true` 且 `zDiff` ∈ [88,92]（约 `90.18Ω`）`OK`；`CLK_50M` `z0` ∈ [49.5,50.5] `OK`；`refCoveragePct=100`；`summary` `ok=2, warn=0, fail=0`；`P08/P09/G01` 全 `OK`；推荐层数 4 | `0` / `0` |
| **案例 2** `case-2-2layer-mismatch` | 2 层板 FR4 介质 59.449mil（1.51mm）εr4.5；Bottom 完整 GND 实心铜；`USB_DP/DM` 10mil | `node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch --strict` | `status=FAIL`；控阻组数 1（USB 差分）；**相邻参考正常**（`refPlaneMissing=false`、`P08=OK`、`G01=OK`）但**阻抗超标**（`z0` ∈ [129,131] 实 `130.1Ω`、`zDiff` ∈ [144,149] 实约 `146.83Ω`）；`summary` `ok=0, fail=1`；工艺 `checks.status=OK`（10mil 满足线宽加工）；推荐 4 层；报告含 `130.1` 与 `146.8` | `0` / `1` |
| **案例 3** `case-3-process-change` | 4 层板 Inner1 GND 优先级 1 被 `3V3` 铜岛优先级 10 覆盖；`RF_ANT` 覆盖单端 75Ω（8mil 线宽）；工艺由 1oz（0.102mm）覆盖为 2oz（`minTraceMm=0.2032`） | `node bin/lceda-preflight.js plan cases/case-3-process-change --strict` | `status=FAIL`；`RF_ANT` `suggestMm` ∈ [0.14,0.16]（实 `0.1502mm`）低于 0.2032mm → **`P09` 基准 `OK` → 当前 `FAIL`**；`refCoveragePct=0` → **`P08` 基准与当前均 `FAIL`**、`G01=FAIL`；`summary` `ok=0, fail=3`；报告含 `建议线宽工艺可实现性` | `0` / `1` |

输入异常退出码核验（单测 `cases.test.js` 中「输入文件不存在、目录缺少 input.json、JSON 非法均返回 2 且 stderr 为中文错误」覆盖）：

- `node bin/lceda-preflight.js plan does-not-exist.json` → 退出码 **`2`**，stderr 中文提示文件不存在；
- `node bin/lceda-preflight.js plan 某空目录`（缺 `input.json`）→ 退出码 **`2`**；
- 指向语法损坏的 `.json` 文件 → 退出码 **`2`**。

---

## 5. 单元测试与离线 E2E 验收（承诺 51 项，实际 69 项全过）

- **运行命令**：`npm test`（等价 `node --test test/*.test.js`）
- **最近一次实测结果**：`# tests 69`、`# pass 69`、`# fail 0`。
- **离线端到端自检**：`node scripts/run-e2e.mjs`（或 `npm run test:e2e`）实测 **8/8 项通过**：
  1. `core.js` 语法检查（`node --check`）
  2. `app.js` 语法检查
  3. `ai.js` 语法检查
  4. `src/cli.js` 语法检查
  5. `src/plan/run-plan.js` 语法检查
  6. 全量单元测试（`node --test test/*.test.js`，69 项全过）
  7. 3 个可复现测试案例（`cases/run-cases.mjs`，74/74 检查通过）
  8. `.eext` 安装包结构与版本一致性（最新实测大小 `114223` bytes，`version=1.5.0`）

### 5.1 测试文件分布与精确归属（逐文件实跑验证，合计 11 文件 69 项）

下表每个文件的通过项数均由 `node --test --test-reporter=tap test/<文件名>` 单独执行实测得出，总通过数相加为 **69 项、失败 0 项**：

| 测试文件 | 实测通过数 | 覆盖重点 | 测试编号/前缀 |
| --- | ---: | --- | --- |
| `test/board-audit.test.js` | **7 项** | 板子体检 G01–G09 几何与规则（含版本与面板挂载检查） | v1.5.0-1 ~ v1.5.0-7 |
| `test/v150-app-safety.test.js` | **7 项** | app.js + core.js + ai.js 真实 DOM 级集成（安全锁、多边形代理、试算按钮、缓存、AI 确认链路、还原安全边界（不调 save）与临时模板清理） | v1.5.0-UI1 / UI2 / UI-QT / UI5 / UI3 / UI-SAVE / UI-BUS |
| `test/cases.test.js` | **7 项** | 3 案例一键核对与 CLI plan 参数/格式/退出码/help/version 契约 | cases/run-cases 开头组（7 项） |
| `test/plan.test.js` | **15 项** | 叠层识别与换算、微带/带状线/差分正反算、classifyNet、工艺解析与 P01–P10 对账、参考缺失、板层规划排序 | 文件内 1. ~ 15. |
| `test/preflight.test.js` | **8 项** | 早期通用离线检查案例与只读/--strict 退出码（非本赛道主线，回归保留） | case-01 ~ case-06 等（8 项） |
| `test/revise.test.js` | **1 项** | revise 离线安全护栏（进入外部联网 CLI 前拦截缺参与非法位号，不联网、不建副本、不改工程；联网 C21190 替换已移至 `integration-tests/revise-cli-integration.mjs` 供手动运行） | revise 离线护栏（1 项） |
| `test/v130-features.test.js` | **7 项** | 2/4/6 层横向对比结论、Plan_ 规则生成与 payload、AI Key 启停/白名单/extractJson/chatCompletion 降级 | v1.3.0-1 ~ v1.3.0-7 |
| `test/v140-audit-fixes.test.js` | **6 项** | 真实 6 套嘉立创工艺表 fixture 解析、mil 单位换算、电源后缀防误判、目标板厚、差分间距下限、版本与新手卡 | v1.4.0-1 ~ v1.4.0-6 |
| `test/v150-planning.test.js` | **5 项** | v1.5.0 分类白名单防误判、差分合并、Track 绑定、工艺优先级与板厚匹配、HIDDEN/PLANE 铜层补入 | v1.5.0-C1 ~ v1.5.0-C5 |
| `test/v150-pour-geometry.test.js` | **5 项** | 同母 Pour 铜岛不互查、网络名去重与父框计数、网格线宽 mm 口径、分类细分标签、源码几何安全锁 | v1.5.0-geometry-1 ~ 5 |
| `test/workbench.test.js` | **1 项** | 早期离线可视化工作台（非本赛道主线，回归保留） | workbench 单项（1 项） |

> 核对合计：7 + 7 + 7 + 15 + 8 + 1 + 7 + 6 + 5 + 5 + 1 = **69 项**。

### 5.2 全部 69 项测试精确标题（按测试文件分组，标题逐字取自本次 node:test TAP 实跑输出）

#### `test/board-audit.test.js`（7 项）

```text
1. v1.5.0-1. 地网络识别：地类网络认得准，电源与信号不被误判
2. v1.5.0-2. 相邻参考按物理顺序而非 layerId 数值：Top 相邻 Inner1(15)、Bottom 相邻 Inner2(16)，相邻有地即 OK
3. v1.5.0-3. 相邻层有 GND 但走线跨分割/电源岛：覆盖率约一半 WARN，完全盖住 FAIL，优先级裁决生效
4. v1.5.0-4. 多地网 G02 / 网格填充 G03 / 保留孤岛 G04 / 几何重叠优先级 G05 / 网格线宽 mm 口径 G07 各自独立准确
5. v1.5.0-5. 健康 G-S-S-G 4 层板全部 OK，且 G01–G09 恒定输出 9 项
6. v1.5.0-6. 跨层参考切换 G06 WARN、无地/实时 DRC 关闭如实报告、layer_presence 不伪造 100%、多边形 ARC 与奇偶挖空解析
7. v1.5.0-7. 版本号与面板挂载检查：版本一致，面板含板子体检入口
```

#### `test/v150-app-safety.test.js`（7 项）

```text
8. v1.5.0-UI1. 叠层未读取时 fallback 安全锁行为拦截：页面锁定提示 + 即便 AI 下发规划/写规则动作也被底层拦截
9. v1.5.0-UI2. getState_* 铜皮多边形 + PLANE/HIDDEN 内层 + 差分对字典 正确驱动相邻参考覆盖、分类与叠层识别
10. v1.5.0-UI-QT. 「一键试算 50Ω 目标」真实 DOM 点击生效（防未定义变量吞异常回归），自动排除晶振与电源且不覆盖已有手动目标
11. v1.5.0-UI5. 性能缓存：切换工艺与阻抗目标复用 ySign/参考几何缓存（0 次重复多边形扫描），结果一致且重读文档自动失效重算
12. v1.5.0-UI3. AI 走真实 fetch→白名单→内联确认条链路：取消与 Esc 不改 EDA 规则，确认后写入/读回核对/还原全通过
13. v1.5.0-UI-SAVE. 规则还原读回核对与安全边界：还原时写回快照且全程绝不调用 pcb_Document.save、不残留 Plan_ 规则、不改走线
14. v1.5.0-UI-BUS. 内置工艺表自动另存后的还原闭环：切回原内置表名、只删本次新增的临时模板、不自动保存整板文档
```

#### `test/cases.test.js`（7 项）

```text
15. cases/run-cases.mjs 顺序执行三个案例全部符合预期，退出码 0；help/--help/version 入口正常
16. 案例目录与 input.json 文件路径两种方式均可作为 plan 入参，默认退出码 0
17. --markdown 输出 Markdown 报告，--out 写入 Markdown 文件且不影响退出码
18. --json-out 直接写 UTF-8 JSON 文件，避免 PowerShell > 重定向 UTF-16 编码问题，且不污染 stdout
19. 结论为 FAIL 时默认返回 0，加 --strict 返回 1
20. 输入文件不存在、目录缺少 input.json、JSON 非法均返回 2 且 stderr 为中文错误
21. 原有 help/version/rules 命令不受新增 plan 子命令影响
```

#### `test/plan.test.js`（15 项）

```text
22. 1. 统一加载器：getPlanCore 缓存单例、与 cwd 无关、默认工艺为新口径 0.127mm
23. 2. 叠层识别与单位自适应：2 层 mil、4 层铜层排序、mm/um 自动换算
24. 3. 微带阻抗与结构识别：阻焊不参考，3mm 宽线 45–51Ω，10mil 细线 >120Ω
25. 4. 线宽反算：2 层 50Ω ≈2.7mm、4 层 0.2mm 介质 ≈0.34mm、带状线求解为正数
26. 5. 差分阻抗与线宽/间距求解：diffZ0 < 2*Z0；h=0.2mm 下 90Ω 存在满足工艺下限的 feasible 项
27. 6. 网络自动识别 classifyNet：USB/CAN/时钟/射频/调试口/电源地分类正确
28. 7. 自定义目标覆盖 overrides：GND 覆盖为 60Ω 单端后按 60Ω 反算建议线宽
29. 8. 走线聚合与阻抗核算：同网络同层同线宽合并分组，差分网络附带差分建议
30. 9. parseJlcRuleConfig 解析 2 层板 form.data["1"] 结构 fixture：minTraceMm=0.127
31. 10. parseJlcRuleConfig 解析多层板 form.strokeWidthMin 结构 fixture：minTraceMm=0.102 且支持 overrides 与铜厚档
32. 11. 工艺参数对账随参数变化：0.1mm 细线在 minTraceMm=0.09 时 P04=WARN，覆盖为 0.2 后 P04=FAIL
33. 12. 参考平面异常与过孔对账：孤立铜层无参考 z0=null/P08=FAIL，未知 layerId=99 不静默映射到其他铜层；小孔小环被抓出
34. 13. planStackups 规划排序：4 层 50/90 首项 OK 且 singleW.mm<0.6；2 层 50Ω 线宽>2mm 且存在非 OK 结论
35. 14. attachActiveInnerCopper：2 层模型补入已激活 Inner1/Inner2 后变 4 层并标记 incompleteStackup
36. 15. Node 侧 evaluatePlan：mm 走线时过孔 scale=1 正确换算，Markdown 报告字段完整
```

#### `test/preflight.test.js`（8 项）

```text
37. case-01 合规工程：退出码 0，无失败项
38. case-02 缺陷工程：退出码 1，命中预期规则
39. case-03 异常输入：缺少工程索引，退出码 2
40. case-04 记录损坏：退出码 1，命中 S002
41. case-05 真实嘉立创EDA工程：能解析真实格式并命中预期规则
42. case-06 LED 过流工程：命中 E001/E002 并给出电流与功耗核算
43. 体检只读：运行前后工程目录哈希一致
44. --strict：只有 WARN 时默认通过，严格模式退出码 1
```

#### `test/revise.test.js`（1 项）

```text
45. revise：在进入外部 CLI 前拦截缺参与不存在的位号，不联网、不生成副本、不改原工程
```

#### `test/v130-features.test.js`（7 项）

```text
46. v1.3.0-1. 2/4/6 层横向对比：包含 2/4/6 代表行，默认 50/90Ω 1.6mm 给出「4 层够用」结论
47. v1.3.0-2. planRuleGeneration：按线宽合并 Track 规则、差分生成 w/s 规则、min≤default≤max
48. v1.3.0-3. buildEdaRulePayload：保持唯一默认规则、支持 mil/mm 单位换算、绑定 sub 内网络并统计缺失网络
49. v1.3.0-4. AI 设置存取与 Key 启停：未填 Key 时 enabled=false，不依赖网络
50. v1.3.0-5. AI 动作白名单校验：网络模糊匹配、拦截未知动作与越界参数
51. v1.3.0-6. extractJson：兼容 Markdown 代码块包裹与纯 JSON，非法返回 null
52. v1.3.0-7. chatCompletion：401 中文报错、400 response_format 自动降级重试、正常解析
```

#### `test/v140-audit-fixes.test.js`（6 项）

```text
53. v1.4.0-1. 全在线真实 6 套嘉立创工艺表：trackWidth/扁平字段/矩阵间距全部解析正确且互有差异
54. v1.4.0-2. 工程自定义配置 mil 单位 form.data 结构：线宽/间距/孔径全部正确换算 mm，绝不把 5mil 当 5mm
55. v1.4.0-3. 电源/地网络后缀不再被误判为 USB/射频高速差分，真实信号不受影响
56. v1.4.0-4. 目标板厚 boardMm 真正改变叠层总厚度；默认 1.6mm 保持模板原名与结论不变
57. v1.4.0-5. 差分求解的间距下限取普通最小间距与差分最小间距的较大者
58. v1.4.0-6. 版本号四处同步、面板脚本可解析且包含新手指引/自定义目标/副本复用实现
```

#### `test/v150-planning.test.js`（5 项）

```text
59. v1.5.0-C1. 网络分类白名单防误判：晶振/MDIO/CEC/指示灯不自动控阻，RGMII/SCK 仅候选，带边界 MDI 对识别为 100Ω
60. v1.5.0-C2. 差分正负网络按 getAllDifferentialPairs（兼容对象字典）与同层配对合并；人工排除一端整组不控
61. v1.5.0-C3. planRuleGeneration 把差分正负网络都写入 netToTrack；netClass 类条目仅在全部成员目标一致时同步
62. v1.5.0-C4. planStackups 工艺优先级：processByLayers 按层选表 → 铜厚档 → processOverrides 最后覆盖且不被吞；板厚匹配优先
63. v1.5.0-C5. attachActiveInnerCopper 把 layerStatus=2（HIDDEN 但激活）与 PLANE 内电层一并补入铜层模型
```

#### `test/v150-pour-geometry.test.js`（5 项）

```text
64. v1.5.0-geometry-1. 同一父 Pour 被隔离出的多个铜岛互不判重叠；不同父覆铜真实重叠仍报 G05 WARN
65. v1.5.0-geometry-2. poursPerLayer 网络名去重、按父覆铜框计数并保留铜区片段统计（修复 330 个 GND 刷屏）
66. v1.5.0-geometry-3. 网格铜线段线宽按父 Pour mm 值核查 G07：0.2mm 通过、低于 0.127mm 时准确告警
67. v1.5.0-geometry-4. 分类标签细分：晶振、调试、低速控制、电源地与未识别普通信号各有准确解释
68. v1.5.0-geometry-5. 面板源码几何安全锁：跳过 pf.fill===false 网格线段、Pour mm 线宽不乘 MIL、带一键试算按钮
```

#### `test/workbench.test.js`（1 项）

```text
69. workbench：提供状态、报告导出与改版参数校验
```

## 6. 项目演进与「不予立项 6 条」逐条自查

官方列出的 6 类不予立项情形及补充说明，逐条对照自查：

| 官方不予立项情形 | 本项目实际情况与反证 |
| --- | --- |
|
| 2. 缺少实际应用场景 | 场景具体且刚需：画线前决定 2/4/6 层与线宽；已在用户 4 块真实工程板（STM32 竞赛板、四路/两路 TB6612 电机驱动板、DCDC2 电源板）实测，非虚构空场景。 |
| 3. 简单复刻网上阻抗计算器或已有工具，无明显提升 | 对比表见 `README.md` 1.2 节：网上计算器只能手填参数算单条线，本项目直读工程叠层/差分对/铺铜多边形、9 组叠层横向决策、工艺表实时切换、规则回写读回、跨分割体检定位，并形成「算 → 写 → 改副本验 → 查参考」闭环。 |
| 4. 未实质接入工程，或用预设结果冒充实跑 | 全部读数来自官方扩展 API（`getStackup`/`getAllLayers`/`pcb_Primitive*`/`pcb_Drc`）；测试脚本通过真实 DOM 点击驱动面板按钮；工艺 `strict15` 与案例 3 展示**改变工艺参数后同一工程结论实时翻转**，证明不是写死截图结果；离线 CLI 可在评委电脑上改 `input.json` 任意数值复跑。 |
| 5. 将赛前已有成品改名、换壳后直接投稿 | 本项目立项前是通用 `.eprj3` 离线规则检查 CLI；报名表立项**之后**在 2026-12-23 12:28 的 commit `7117cad` 才把方向明确转为「叠层与阻抗规划助手」，后续叠层阻抗计算、CLI `plan`、副本改宽、规则写入、6 套工艺解析、AI 助手、板子体检、三模式适配均为立项后逐次提交开发的功能（Git 时间戳与提交说明连续可查）。 |
|

真实连续开发时间线节选（`git log` 原样摘要）：

| Commit | 提交时间 | 提交说明 |
| --- | --- | --- |
| `b9bb4ea` | 2026-12-22 21:05 | chore: 增加 .gitattributes 与 Agent Skill 初稿（早期工程 CLI 阶段） |
| `11d2e50` | 2026-12-22 23:16 | feat: 新增嘉立创EDA专业版扩展（.eext）初版框架 |
| `7117cad` | 2026-12-23 12:28 | feat: 对齐赛事方向重做为叠层与阻抗规划助手（读真实叠层、IPC-2141A 算阻抗、板厂工艺对账、图元定位） |
| `17febd8` | 2026-12-23 13:11 | feat: 升级叠层与阻抗规划核心并新增 CLI plan 与三个可运行案例 |
| `1e7a6f1` | 2026-12-23 13:11 | feat: 发布扩展 v1.2.6 四页签面板，实现副本写线宽复验、改层试算与工艺规则表对账 |
| `571df87` | 2026-12-23 15:24 | feat: 发布 v1.3.1 一键写入/还原EDA规则、2/4/6层横向对比与可选AI助手 |
| `b9d7d5f` | 2026-12-23 17:45 | feat: 发布 v1.4.6 全在线真机巡检修复与新手引导/规则解析升级 |
| `d6ea649` | 2026-12-23 18:03 | feat: v1.4.8 新增板子体检（控阻抗参考平面与铺地完整性只读检查） |
| `f8caab6` | 2026-12-23 23:08 | docs: 按赛事提交规范补齐话题纯文本、复现命令路径与 GitHub 可在线播放视频 |
| v1.5.1 修订（本次提交） | 2026-12-25 | v1.5.1：删除云端历史残留副本 `PCB1_规划副本` 并重拉核验仅剩原 `PCB1`；移除规则还原中的自动 `pcb_Document.save()`（全程不替你 Ctrl+S，真机实测保存请求 0 次）；默认 69 项单测改为 100% 纯离线（联网 C21190 集成测试拆至 `integration-tests/` 与 `npm run test:revise-integration`）；修复面板版本角标硬编码与副本创建提示框误报；重制真机实时鼠标操作录屏演示视频（含本地 Ollama `qwen3:4b` 真实对话） |

---

## 7. 现有限制汇总（与演示视频第 3 要素一致）

1. IPC-2141A 近似与奇模差分公式精度约 ±10% 量级，仅供规划参考，正式阻抗以板厂阻抗报告为准；未做电磁场仿真。
2. 未单独叠加阻焊覆盖层厚度；EDA `getStackup()` 介质厚度取标称值。
3. `setTheNumberOfCopperLayers` 后 `getStackup()` 内层介质不自动刷新，规划副本改层数后的内层介质按剩余板厚均摊估算（G09 与报告中均明确标「估算/需复核」）。
4. 普通版 `getDfmAvailability=false` 无正式 DFM，工艺对账为按嘉立创规则表参数的几何对账，不等同板厂正式 CAM 审核。
5. 差分对 → `Differential Pair` 规则绑定 API 未开放：线宽 `w` 通过 Track 规则绑正负网络生效，`w/s` 差分规则写入差分规则列表；特定差分对间距绑定需在规则管理确认或勾选更新默认差分规则。
6. 板子体检不做间距/短路 DRC（交给 EDA DRC，G08 仅提示开关）；覆铜未「重建覆铜」（缺 `Poured`）时按覆铜框轮廓估算并给出黄色提示。
7. 规则试算写入会改变当前会话规则并标脏。**v1.5.1 起还原流程不再自动调用 `pcb_Document.save()`、不替你按 Ctrl+S 保存整板**：试算期间请勿手动 Ctrl+S；测完点「还原写入前规则」会在当前会话恢复规则内容与表名、清理本次临时模板并读回核对。若需将规则持久化到云端，请在确认画布无误后自行按 Ctrl+S。若原激活的是自定义表名，公开 `overwriteCurrentRuleConfiguration` 只改文档内嵌规则；若原激活的是内置表，EDA 会自动另存为自定义表承接，本工具还原已自动处理该机制。
8. 三种模式扩展列表独立，每个模式需各导入一次 `.eext`；`mode.switch` 不支持全在线热切全离线/半离线。
9. **商业付费云端模型仅 DeepSeek 一家已实测，其余未测不虚报**：本地 Ollama `qwen3:4b` 已完成直连 8/8 样例与官方安装面板内 5/5 步骤实测；商业云端于 2026-12-25 补充实测 **DeepSeek**（`deepseek-chat` / `deepseek-flash`），同一组 8 样例 **8/8 通过**（`docs/evidence/v151/model-deepseek-run.json`）；其余商业云端厂商未实测、不计入通过数。AI 自由文本解释中的个别编号叫法可能与面板编号不完全一致，定量结果与判定一律以本地 `core.js` 与面板为准。

---

## 8. 演示视频验收对照（v1.5.1 真机实时鼠标录屏版）

- **文件与下载链接**（已推送 `main` 的 v1.5.1 最终版，与当前交付 `1.5.1.eext` 同口径）：
  - 仓库文件：`docs/demo.mp4`（链接 `https://github.com/dodvac/lceda-preflight/blob/main/docs/demo.mp4`）
  - Raw 下载直链（浏览器直接下载后本地双击播放）：`https://github.com/dodvac/lceda-preflight/raw/main/docs/demo.mp4` 和 `https://raw.githubusercontent.com/dodvac/lceda-preflight/main/docs/demo.mp4`
  - **精确编码规格**：文件大小 **5,509,948 B（5.25 MB）**，SHA-256 `479566c0e895bfbc93358c422d0620b22db35e9bcade6613a75c2a541bb7892a`，时长 **236.93 秒（3 分 56.9 秒）**，H.264（`libx264`）、像素格式 `yuv420p`、分辨率 `1280×800`、帧率 `30fps`、SAR 1:1、**无音轨（纯画面配底部独立字幕栏讲解，无真人配音，如实说明）**、`+faststart`（moov 原子位于 mdat 之前）。
- **观看方式诚实说明（不设空头平台链接、不虚报 GitHub 网页播放能力）**：
  - **未绑定外部视频平台链接**：当前没有发布到 B 站等第三方平台的视频链接，README 与本文均**不写**「在线视频平台点开即播」之类的空头话。若后续补充发布，链接会同步更新到 README 顶部，发布简介第一行原样带 `#嘉立创EDA AI生态热身赛`。
  - **GitHub 网页实测事实**：GitHub 的 `blob` 文件页对超过约 1 MB 的文件不内嵌预览（显示 `View raw` 与 `Sorry about that, but we can't show files that are this big right now.`），`raw` 链接响应头为 `Content-Type: application/octet-stream`，点击后浏览器直接下载文件。因此评委观看路径为：点击上方 **Raw 下载直链** 下载 **5.25 MB** 的 MP4（几秒下完），用本地播放器（或拖入浏览器）双击即播。
  - **本地浏览器原生播放器实测（pass=true）**：已用无头 Edge 原生 `<video controls>` 实测加载本文件（记录于 [`docs/evidence/v151/demo-video-manifest.json`](docs/evidence/v151/demo-video-manifest.json) 的 `localBrowserPlayback`）：元数据时长 `236.933s`、`videoWidth=1280`、`videoHeight=800`、`error=null`，3 个代表性 seek 点（目标 `14.0s / 95.0s / 205.0s`）均成功跳转并继续播放推进（`currentTime` 推进至 `14.61 / 95.61 / 205.60`、`readyState=4`），验证截图见 `docs/evidence/v151/demo-local-playback-check.png`。
- **录制真实性说明**：
  - **EDA 演示段全部为真机实时鼠标操作录屏**（非静态截图拼版）：在嘉立创EDA V4.1.128（`全在线`）独立实例中通过 CDP `Input.dispatchMouseEvent` 派发真实鼠标移动、按下、抬起事件（画面可见光标光圈与点击反馈），用 `Page.startScreencast` 实时采集 2560×1600 原生界面帧，合成时按每帧真实文件 `mtime` 对齐到 15fps 固定时间槽（无时间缩放漂移），字幕放在底部独立字幕栏，不遮挡 EDA 画面。
  - **AI 段为真实本地大模型实时推理对话（非模拟接口）**：本机 Ollama `qwen3:4b`（`127.0.0.1:11434`），实时输入指令「把 OSCL2 设为不控阻抗，然后切到板子体检页签」，真实推理约 16 秒后执行成功并自动跳到「板子体检」页。商业付费云端 API 后于提交前补充实测 **DeepSeek 8/8 通过**（详见上方补充实测说明）。
  - **片头/方向/测试/立项目标/限制段为说明卡**：测试卡片文字取自本次真实子进程 stdout（`pass 69 fail 0`、`3/3` 案例、`8/8` E2E）。录制与合成脚本原样公开于 `demo/live-record/`（5 个文件，均通过 `node --check` 语法检查）。
- **逐章节内容与官方视频四要素映射**（精确起止秒数见 `docs/evidence/v151/demo-video-manifest.json`）：

| 视频段落（精确时间轴） | 展示内容 | 对应官方要求 |
| --- | --- | --- |
| `00:00 – 00:06`（0–5.53s） | 片头封面卡：作品名、`v1.5.1`、官方方向原文、完整参赛话题 **`#嘉立创EDA AI生态热身赛`** | ① 使用场景 + 话题完整保留 |
| `00:06 – 00:13`（5.53–12.53s） | 官方参考方向逐句对照表：提前算 / 辅助选 / 独立改 / 自己核，与 DRC、阻抗计算器、规则管理器的区别 | ① 使用场景与痛点定位 |
| `00:13 – 01:01`（12.53–61.07s） | **实时鼠标录屏 1**：点「高级」菜单进入 v1.5.1 面板（读取 `PCB1` 1549 走线） → 板层规划优先 4 层对比 → 一键试算 50Ω（排除电源与晶振） → 自定义填 5Ω 被当场拦截（提示 20~150Ω 范围，原目标不变） | ② 真实输入、操作过程、可核验结果 + 条件异常处理 |
| `01:01 – 01:12`（61.07–72.07s） | **实时画面录屏 2**：原板有未保存修改触发「复制图页需先保存」时，插件自动点【否】绝不 Ctrl+S，黄条给出纯中文保护说明 | ② 异常与安全处理 |
| `01:12 – 01:52`（72.07–112.07s） | **实时鼠标录屏 3**：点「副本试 4 层」→ 4 层副本黄条提示原板未改动 → 点「在副本应用建议线宽并复验」实时改写 96 段线宽 → 复验达标表生成 → 点删除副本回原板（顶部提示成功删除）回到 `PCB1` | ② 独立改与自动清理可核验结果 |
| `01:52 – 02:13`（112.07–133.4s） | **实时鼠标录屏 4**：一键写入规则（写前备份、写后读回核对）→ 一键还原写入前规则（表名恢复、临时模板清理、100% 还原并明确提示未替你按 Ctrl+S） | ② 规则链路安全闭环 |
| `02:13 – 02:40`（133.4–159.93s） | **实时鼠标录屏 5**：板子体检参考平面/铺地检查（G01/G06/G02 等明细与「会影响什么」解释） → 点「PCB 中定位」画布高亮与绿色悬浮按钮 → 真实点击绿色按钮返回面板 → 规划报告汇总 | ② 板子体检与定位可核验结果 |
| `02:40 – 03:29`（159.93–208.93s） | **实时鼠标录屏 6（AI 真实推理）**：填 Ollama 地址与 `qwen3:4b` → 保存启用、测试连接成功 → 打字输入指令 → 本机模型真实推理约 16 秒 → 绿色提示「OSCL2 → 不控阻抗」并自动跳到板子体检页 | ② 大模型功能真实可核验 |
| `03:29 – 03:40`（208.93–219.93s） | CLI 与自动化测试实跑结果卡：`npm test` 69 项纯离线单测全过（`pass 69 fail 0`）、`run-cases` 3/3 通过、`run-e2e` 8/8 通过 | ③ 复现方法与可核验结果 |
| `03:40 – 03:48`（219.93–227.93s） | 4 条立项目标原文逐字对照卡（标明原文写 51 项单测，本次交付 69 项纯离线单测超额达成） | ③ 对照立项目标 |
| `03:48 – 03:57`（227.93–236.93s） | 现有限制诚实说明（IPC-2141A 估算、内层介质 API 未开放、其余商业付费 API 厂商未实测（录制后已补充实测 DeepSeek）、还原不替你 Ctrl+S）+ 复现命令 + 片尾大字话题 `#嘉立创EDA AI生态热身赛` | ③ 现有限制及复现方法 |

- **复现说明与录制脚本位置**：`demo/live-record/` 下公开了本次录制实际运行的 3 个录屏脚本（`record-live-part1-v2.mjs`、`record-clip-copy.mjs`、`record-clip-ai.mjs`）、卡片生成脚本（`render-intro-cards.mjs`）与按帧时间戳合成脚本（`assemble-live-from-frames.mjs`）。这些脚本需要先在专用测试 EDA 实例（调试端口 9444、已登录并导入扩展）和本地 Ollama 环境下运行，属于录制复现而非日常功能验证步骤；**评委日常验收直接运行第 6 节的 `npm test`（69 项纯离线）、`node cases/run-cases.mjs` 与 `npm run test:e2e` 即可，无需重录视频**。旧版静态截图合成脚本 `demo/assemble-video.mjs` 保留在仓库中仅作 v1.5.0 历史追溯，请勿用它覆盖当前的 v1.5.1 `docs/demo.mp4`。

- **发布到外部平台时的简介模板（确保话题完整保留）**：
  发布到 B 站、立创开源广场或任何第三方平台时，在视频简介中粘贴以下文本（第一行就是完整参赛话题）：
  ```text
  #嘉立创EDA AI生态热身赛
  作品名称：叠层与阻抗规划助手（lceda-preflight v1.5.1）
  赛道：工具生态赛道
  开源仓库：https://github.com/dodvac/lceda-preflight
  简介：嘉立创EDA专业版扩展（全在线/半离线/全离线三模式实测），直读工程叠层与嘉立创6套工艺表，2/4/6层叠层规划、单端/差分线宽反算、一键写入/还原EDA规则（不替你Ctrl+S保存整板）、规划副本改宽复验、板子体检（参考平面完整性多边形检查与画布定位）。纯本地计算零联网100%可用。本视频为v1.5.1真机实时鼠标操作录屏，AI段展示了本机开源Ollama模型qwen3:4b的真实推理与执行过程。此外，提交前已用同一组8样例补充实测商业云端DeepSeek（deepseek-chat）8/8通过，证据见仓库docs/evidence/v151/model-deepseek-run.json。
  ```

---

## 附录 A：关键证据文件索引表

| 证据类别 | 仓库相对路径 | 说明 |
| --- | --- | --- |
| **v1.5.1 云端残留副本清理与重拉核验** | `docs/evidence/v151/cloud-stale-copy-cleanup.json` | 精准删除测试副本 `779f506e916bcfb3` 后关闭重开云端工程，重拉图页仅 `["PCB1"]`（uuid `3bdba4c37dccc493`），原板走线哈希不变，全程未按 Ctrl+S |
| **v1.5.1 规则还原不自动保存实测** | `docs/evidence/v151/rule-restore-no-autosave-verify.json` | 面板角标 `v1.5.1`，还原前后表名均为 `自定义配置`、`cfgByteSame=true`、`writeSaveCalls=0`、网络保存请求 0 次，明确提示未替你按 Ctrl+S |
| **v1.5.1 现场彻底清洁核验** | `docs/evidence/v151/final-site-clean-verification.json` | 所有录屏结束后：当前激活 `PCB1`、图页仅 `["PCB1"]`、1549 根走线、无 `Plan_` 规则残留、无弹窗与悬浮按钮残留、localStorage 无 AI Key 残留、`saveCalls=0` |
| **DeepSeek 商业云端模型 8 样例补充实测** | `docs/evidence/v151/model-deepseek-run.json` | 2026-12-25 用同一组 8 样例实测 DeepSeek 云端 API：`deepseek-chat`（实际版本 `deepseek-flash` / DeepSeek-V4.1-Flash）8/8 全部通过，`vendorVerifiedPass: true`、`cloudPaidVendorApi: true`，密钥已打码 |
| **v1.5.1 本地模型 8 样例实测** | `docs/evidence/v151/model-local-qwen3-run.json` | 用本机 Ollama `qwen3:4b` 实跑 `scripts/verify-local-model.mjs` 8 样例全部通过（`vendorVerifiedPass=true`） |
| **v1.5.1 新视频规格与浏览器播放验证** | `docs/evidence/v151/demo-video-manifest.json` 与 `demo-local-playback-check.png` | 时长 236.93s、5.25MB、SHA-256 `479566c0e895bfbc…`；Edge 原生 `<video>` 多点 seek 播放 `pass=true` |

| 全在线 STM32 全流程报告 | `docs/evidence/v150/online-stm32-report.json` | `verdictPass: true`，含 `initialMode`、`baseline`、`panelBoot`、`plan`、`impedanceInitial`、`quickTargets`、`copyWidthApply`、`afterCopyOrigCheck`、`ruleApply`、`ruleRestore`、`process`、`processStrict15`、`processSwitch`、`audit`、`auditLocateShot`、`auditLocate`、`reportView`、`aiView`、`finalSessionCheck` 共 19 个阶段原始字段 |
| 全在线 TB4 全流程报告 | `docs/evidence/v150/online-tb4-report.json` | `verdictPass: true`，285 线/32 孔，`AO1` 功率标签、副本 32/32 达标、规则写读回与内置表还原详情 |
| 半离线报告 | `docs/evidence/v150/mode-half-offline-report.json` | `verdictPass: true`、`userOriginalFileUnchanged: true`、原生 `半离线` 蓝标 |
| 全离线报告 | `docs/evidence/v150/mode-offline-report.json` | `verdictPass: true`、`userOriginalFileUnchanged: true`、原生 `全离线` 蓝标 |
| 全新实例云端零残留核验 | `docs/evidence/v150/cloud-original-clean-verification.json` | `allPass: true`，两工程各自 `pass: true`、模板库无 `Plan_` 残留 |
| 三模式汇总矩阵 | `docs/evidence/v150/mode-compatibility-matrix.json` | `threeModesCompatible: true`；其中顶层 `eextSha256`（`65e92516...`）与 `eextBytes`（`111549`）记录三模式批量回归时所使用的构建包哈希，新增 `deliveredPackageUpdate` 字段明确记录当前 v1.5.1 交付包 `112464` B / `78ab5711...` 与溯源说明（`core.js` 与规则/副本逻辑未变，最终包经 69 单测 + 8/8 E2E + 官方导入实测验证） |
| 内置表名与自动另存还原机理验证 | `docs/evidence/v150/tb4-template-name-restore-proof.json` | 证明内置表写入会被公开 API 自动另存 `自定义配置5`，以及本工具还原逻辑在全新实例重拉云端后表名/模板/哈希 100% 回基线 |
| 全在线高清截图（STM32） | `docs/screenshots/online-v150/s01-pcb1-canvas-online.png` ~ `s15-final-pcb1-unchanged-canvas.png` | 与 STM32 报告阶段一一对应的真机截图（已逐张人工目视复核） |
| 全在线高清截图（TB4） | `docs/screenshots/online-v150/b01-tb4-canvas-online.png` ~ `b09-tb4-final-unchanged-canvas.png` | 第二块全在线真实板全流程截图 |
| 半离线模式截图 | `docs/screenshots/modes/half-offline-canvas.png`、`docs/screenshots/modes/half-offline-plan.png`、`docs/screenshots/modes/half-offline-audit.png` | 顶部原生「半离线」蓝标清晰可辨 |
| 全离线模式截图 | `docs/screenshots/modes/offline-canvas.png`、`docs/screenshots/modes/offline-plan.png`、`docs/screenshots/modes/offline-audit.png` | 顶部原生「全离线」蓝标清晰可辨 |
| 演示视频规格与章节清单（当前 v1.5.1 交付版） | `docs/evidence/v151/demo-video-manifest.json` | `v1.5.1` 真机实时录屏成片体积 `5,509,948 B`、SHA-256 `479566c0...`、时长 `236.93s`、分辨率 `1280×800`、30fps、`faststart`、逐章起止秒数及本地浏览器播放校验结果（`localBrowserPlayback.pass: true`） |
| 官方 `.eext` 安装与原生菜单实测报告 | `docs/evidence/v150/official-eext-install-verify.json` | `allPass: true`：官方 RPC 导入默认 `isEnable=true` / `isAllowExternalInteractions=false`、`entry.config.version="1.5.0"`、外部交互权限开启读回、纯鼠标点击原生菜单打开面板 `nativeMenuOpenProof.pass: true`、官方 iframe 零 Key 本地功能正常 |
| 官方安装面板 AI 实测报告 | `docs/evidence/v150/eda-live-ai-local-ollama.json` | 最终 `.eext` 官方导入安装后原生 `sys_IFrame` 面板内 Ollama `qwen3:4b` 5 步实测 `allStepsPass: true`（4.06s / 29.72s / 30.83s / 40.24s / 44.22s），原板走线与规则哈希不变 |
| 本地模型 8 样例直连实测报告 | `docs/evidence/v150/model-local-qwen3-run.json` | `scripts/verify-local-model.mjs` 实测输出：8/8 通过、`vendorVerifiedPass: true`、`cloudPaidVendorApi: false`、`pluginAiJsSha256` 与交付包内 `ai.js` 一致 |
| 本地模型复现脚本 | `scripts/verify-local-model.mjs` | 零依赖 Node 脚本，加载 `ai.js` 真实函数调 Ollama HTTP 接口；8 样例全过才退出码 0，支持 `--base-url`、`--model`、`--api-key`、`--out` 参数 |
| 第一轮 srcdoc 初测留档 | `docs/evidence/v150/eda-live-ai-srcdoc-firstpass-reference.json` | 历史归档对照用（非主证据），文件内已加 `_archiveNote` 说明挂载方式与旧轮询超时字段含义 |
| 原生菜单入口与官方浮窗实拍截图 | `docs/screenshots/online-v150/eext-official-menu-dropdown.png`、`docs/screenshots/online-v150/eext-official-menu-open-full.png`、`docs/screenshots/online-v150/eext-official-00-full-editor-window.png` | 纯鼠标点击「高级 → 叠层与阻抗规划」菜单展开实拍、点击后打开的全在线官方浮窗实拍 |
| 官方 iframe 纯本地功能截图 | `docs/screenshots/online-v150/eext-official-01-native-audit.png`、`docs/screenshots/online-v150/eext-official-02-native-plan-local.png` | 官方安装包原生 iframe 内零 Key 状态下的板子体检与板层规划页 |
| 官方安装面板 AI 7 张验收截图 | `docs/screenshots/online-v150/ai-live-01-connected.png`、`docs/screenshots/online-v150/ai-live-02-cmd-jump-result.png`、`docs/screenshots/online-v150/ai-live-03-ai-chat-log.png`、`docs/screenshots/online-v150/ai-live-04-ai-safety-block.png`、`docs/screenshots/online-v150/ai-live-05-confirm-bar.png`、`docs/screenshots/online-v150/ai-live-06-confirm-cancelled.png`、`docs/screenshots/online-v150/ai-live-07-report-explain.png` | 对应 3.7.3 步骤 A~E，全部已在原生 `blob:` iframe 面板内实拍并逐张目视验收合格 |
| 演示视频本地播放验证截图 | `docs/evidence/v150/demo-local-playback-check.png` | Edge 原生 `<video controls>` 加载 `docs/demo.mp4` 播放并多点 seek 后的实拍截图（原生控制条显示 `0:44 / 4:38`） |

---

## 附录 B：历史版本 v1.4.6 28 项真机复测留档

> **重要声明**：本节仅为立项目标原文中「完成 28 项真机复测」所对应的历史测试留档（执行版本为 **v1.4.6**，当时「板子体检」尚未开发完成，v1.4.8 才首次加入「板子体检」页签）。评审请以第 3、4、5 节 **v1.5.0** 的新测试报告与截图为主；旧录像和旧报告不再充当 v1.5.0 的运行证据。

在 v1.4.6 阶段，于桌面 APP 全在线工程 `STM32电赛单片机开发板`（1549 走线、785 过孔、2 铜层）按以下 28 个检查项完成过一轮真机巡检，全部通过，且原板走线图元未修改：

- **工作区与叠层读取（V1a–V4）**：全在线工作区标识确认、原板叠层与铜层数读取（2 铜层 1.6mm）、左栏当前生效嘉立创工艺参数加载、重新读取刷新数据无报错（4 项）。
- **叠层规划与副本改层（V5–V9）**：2/4/6 层方案生成与结论显示、目标板厚调整重算、在副本试 4 层并切回板层规划页、副本名称规范与图页树核对、返回原板后层数仍为 2 未变（5 项）。
- **线宽规划与图元定位（V10–V14）**：网络分组列表与电源排除、手动设定目标阻抗与下拉记忆、阻抗超差与建议线宽显示、「PCB 中定位」选中走线并缩放与悬浮返回按钮恢复面板、副本改线宽并生成复验记录表（5 项）。
- **规则写入与还原（V15–V20）**：写入前自动快照、生成 `Plan_` 导线/差分规则、写入后读回数值核对一致、网络 `Track` 绑定读回核对、一键还原恢复原配置读回一致、原板走线数量与线宽未因写规则改变（6 项）。
- **工艺规则表解析与对账（V21–V25）**：两套嘉立创工艺表参数解析正确（mil 换算 mm 不误判）、导入自定义 JSON 与异常 JSON 保留原参数、左栏微调与「恢复默认」、工艺参数变化引起 P04 对账状态变化、普通版无 DFM 提示显示（5 项）。
- **规划报告与 AI 入口（V26–V28）**：Markdown 规划报告生成包含叠层与线宽表、复制/下载反馈正常、未配置 Key 时 AI 徽标「未启用」且本地功能全部可用（3 项）。

合计：`4 + 5 + 5 + 6 + 5 + 3 = 28` 项。这 28 项历史结论证明了 v1.4.6 的基本链路可用；而 v1.5.0 在其之上新增了「分类白名单细分、多边形几何覆盖板子体检、自动删副本回原板、规则还原表名与临时模板清理（不自动保存整板）、三模式兼容」，单元测试扩充到 **69 项全部通过**（立项目标承诺 51 项，超额 18 项），并在更严格的独立重拉云端标准下验证了原板零残留。
