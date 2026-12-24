# 叠层与阻抗规划助手 · lceda-preflight

> **参赛话题：#嘉立创EDA AI生态热身赛**  
> **赛道**：工具生态赛道 ｜ **选题**：叠层与阻抗规划助手  
> **官方参考方向**：「开发一款叠层与阻抗规划助手，结合PCB工程及板厂工艺参数，辅助工程师规划板层结构和走线线宽」

![版本](https://img.shields.io/badge/version-v1.5.0-2dd4bf) ![嘉立创EDA](https://img.shields.io/badge/嘉立创EDA专业版-V4.1%2B%20(实测V4.1.128)-2563eb) ![三种运行模式](https://img.shields.io/badge/全在线·半离线·全离线-三模式实测通过-16a34a) ![单元测试](https://img.shields.io/badge/单元测试-69%2F69%20通过-22c55e) ![案例](https://img.shields.io/badge/CLI案例-3%2F3%20通过-22c55e) ![零联网](https://img.shields.io/badge/纯本地核心-零联网%20100%25可用-orange) ![本地模型实测](https://img.shields.io/badge/本地Ollama模型实测-8%2F8%20通过-38bdf8) ![协议](https://img.shields.io/badge/License-MIT-64748b)

**画第一根线之前，把「几层板够用、线宽该画多粗、参考平面有没有断」一次算清楚。**  
本工具直接读取嘉立创EDA 当前 PCB 的真实叠层、走线、过孔、铺铜多边形和嘉立创内置 6 套工艺规则表，给出 2/4/6 层共 9 组叠层对比与线宽建议；支持把导线/差分规则一键写入 EDA（自动读回核对、一键完整还原）、在独立「规划副本」改线宽自动复验，并附带嘉立创 DRC 不查的「板子体检」（控阻抗线下方的相邻参考平面完整性检查 + 画布定位高亮）。

**不接任何大模型也能 100% 完整使用，纯本地计算、零联网；大模型只是可选的自然语言指令入口。**

---

## 🔗 评委与访客快速直达

| 你想找什么 | 直达位置 |
| --- | --- |
| 🎬 **演示视频（v1.5.0）** | 视频文件 [`docs/demo.mp4`](docs/demo.mp4)（**4.47 MB**）｜ [GitHub 文件页（点 Raw 获取）](https://github.com/dodvac/lceda-preflight/blob/main/docs/demo.mp4) ｜ [Raw 链接](https://github.com/dodvac/lceda-preflight/raw/main/docs/demo.mp4) ｜ 在线视频平台链接见下方「演示视频说明」（注：GitHub 文件页对 >1MB 文件统一显示 View raw，不内嵌播放，如实说明见下） |
| 📦 **一键安装包（`.eext`）** | [`release/lceda-preflight-1.5.0.eext`](release/lceda-preflight-1.5.0.eext)（大小 **114,223 B**，SHA-256 `03c193617dd75cb8688a217e7032f2805f6debb8faabdd1236cc6b105c25ad01`，已做官方通道导入与原生菜单点击实测） |
| 📋 **目标验收表（立项目标逐字对照 + 加权自评 + 69 项单测清单）** | [`ACCEPTANCE.md`](ACCEPTANCE.md) |
| 🧪 **3 个可复现测试案例** | 命令与预期结果见本文 [第四节](#四离线-cli-与-3-个可复现测试案例)，原始数据在 `cases/`；另附本地模型实测脚本 `scripts/verify-local-model.mjs` |
| 🤖 **大模型接入与实测诚实说明** | [`docs/model-compat.md`](docs/model-compat.md)（**本地开源模型 Ollama `qwen3:4b` 已实测 8/8 通过、官方安装面板内 5/5 通过；商业付费云端大模型 API 未实测，云端厂商实测数为 0**） |
| 🤖 **给 AI Agent 调用的使用说明（Skill）** | [`skills/lceda-preflight/SKILL.md`](skills/lceda-preflight/SKILL.md) |
| 📊 **真机实测原始证据（JSON）与高清截图** | `docs/evidence/v150/`、`docs/screenshots/online-v150/`、`docs/screenshots/modes/` |

![原板画布定位高亮与一键返回面板](docs/screenshots/online-v150/s12-audit-canvas-highlight.png)

> 上图：在用户自己的云端原板（`STM32电赛单片机开发板 · PCB1`，原生蓝标 **`V4.1.128 | 全在线`**）上点击「板子体检」的「PCB 中定位」，EDA 自动选中并缩放高亮 Top Layer 上 15 段控阻抗相关走线，顶部浮现绿色返回按钮「点这里返回『叠层与阻抗规划』面板」。

---

## 🎬 演示视频说明（对应官方视频四要素）

本仓库演示视频为 **`v1.5.0` 最终交付版**全新重制（与最终安装包哈希 `03c19361...` 完全对应），完整展示 `v1.5.0` 全部 6 个页签（含「板子体检」与画布定位高亮返回）、三模式实测、本地 Ollama 模型实测结果与 CLI 真实子进程实跑。编码规格：**`1280×800`、20fps、H.264（`yuv420p`）+ AAC 音轨、`+faststart`（moov 头前置）**，时长 **4 分 38.6 秒（278.55 秒）**，文件大小 **4.47 MB（4,684,408 B）**。已通过 Edge 浏览器原生 `<video controls>` 标签完成解码与 3 个时间点（13.9s / 125.3s / 245.1s）拖动进度条播放推进实测（`videoWidth=1280`、`videoHeight=800`、`error=null`、`readyState=4`、`pass=true`）。

  **关于 GitHub 在线观看方式的如实说明（已推送到线上后实测核验，绝不夸大）**：GitHub 仓库的 `blob` 文件页对超过约 1 MB 的文件统一走代码预览器大小限制，页面显示 `View raw` 与 `Sorry about that, but we can't show files that are this big right now.`（未登录访客同样如此，2026-12-24 线上实测截图见 [`docs/evidence/v150/github-online-video-playback.png`](docs/evidence/v150/github-online-video-playback.png)）；同时 `raw` 直链响应头为 `Content-Type: application/octet-stream` 与 `X-Content-Type-Options: nosniff`，浏览器打开 `raw` 链接会直接下载 MP4 文件而非内嵌播放。因此观看方式分两种：① **在线视频平台直接观看（推荐评委使用，点开即播）**：发布到视频平台后链接与本条说明同步更新在下方列表首位，发布简介完整带 `#嘉立创EDA AI生态热身赛`；② **仓库文件获取观看**：点 `View raw` / Raw 链接下载 `docs/demo.mp4`（4.47 MB），下载后用系统自带播放器、Edge 或 VLC 双击即可完整播放（H.264 `yuv420p` 通用格式，秒开不卡）。

- **文件校验与机器可读清单**：SHA-256 为 `e660935fa8c0c0e5f4afcaa0f221b5b022dd49eb67076235bcd6187695dd1deb`；精确规格、逐章起止秒数与本地浏览器播放校验记录见 [`docs/evidence/v150/demo-video-manifest.json`](docs/evidence/v150/demo-video-manifest.json)，原生播放器验证截图见 [`docs/evidence/v150/demo-local-playback-check.png`](docs/evidence/v150/demo-local-playback-check.png)。一键重编命令：`node demo/assemble-video.mjs`（内部自动跑 69 项单测并硬断言 `pass 69 fail 0`、实跑 3 个 CLI 案例、编码并用浏览器原生播放器自检，全部通过才允许出片）。

[![演示视频封面：叠层与阻抗规划助手 v1.5.0（点击观看）](docs/demo-cover.png)](https://github.com/dodvac/lceda-preflight/blob/main/docs/demo.mp4)

> 点击上方封面进入 GitHub 文件页；在 GitHub 文件页点右上角 **Raw** 按钮（或点页面中间 `View raw`）即可下载 4.47 MB 的 MP4 文件，下载后本地播放器双击即播。

- **观看与下载地址**（已推送 `main` 实测可访问；仓库最新提交记录见 GitHub `main`）：
  - GitHub 文件页（点页面 `View raw` 或右上角 `Raw` 下载后播放）：<https://github.com/dodvac/lceda-preflight/blob/main/docs/demo.mp4>
  - Raw 直链（浏览器触发下载，下载后本地双击播放）：<https://github.com/dodvac/lceda-preflight/raw/main/docs/demo.mp4> 、<https://raw.githubusercontent.com/dodvac/lceda-preflight/main/docs/demo.mp4>
- **视频简介与话题**：视频片头与片尾均完整展示参赛话题 **`#嘉立创EDA AI生态热身赛`**，同时写入 MP4 文件自身的 `title` 与 `comment` 元数据。若将视频转发至 B 站等平台，请在视频简介原样粘贴 `#嘉立创EDA AI生态热身赛`（模板见 `ACCEPTANCE.md` 第 8 节）。
- **视频精确章节时间轴**（时间点四舍五入到秒，精确起止秒数见上方 manifest）：

| 时间段 | 段落内容 | 对应官方视频要素 |
| --- | --- | --- |
| `00:00 – 00:31` | 片头（作品名、v1.5.0、完整话题）→ 4 类工具对比与官方参考方向 → 三大痛点卡 → 全在线原生蓝标 STM32 原板（1549 走线 / 785 过孔） | ① 使用场景 + 话题保留 |
| `00:31 – 01:18` | 全在线核心实操：板层规划 2/4/6 层 9 组对比与「优先 4 层」 → 一键试算 50Ω → 2 层超差 +160.2%（108.2mil / 130.10Ω）→ 副本改宽 26 段达标与删副本回原板 → 规则写入读回 1/1 与 4/4 → 一键还原 100% 落库 | ② 真实输入、操作过程、可核验结果 |
| `01:18 – 02:20` | 条件变化与异常处理 + 板子体检：非法 5Ω 拦截、空目标锁定、电源地不控 → 工艺 P04 默认「需确认」对比 strict15 抬高门槛后「不通过」→ 多层工艺表联动 → 板子体检多边形覆盖、G01/G06/G02、画布高亮 15 段与 FAB 返回 → Markdown 报告 | ② 条件变化或异常时如何处理 + 最新功能 |
| `02:20 – 03:11` | 第二块全在线原板（四路 TB6612）AO1 功率标签与 32/32 副本改宽、Poured 未重建诚实提示 → 内置表自动另存机制与全新实例云端重拉零残留铁证（allPass=true）→ 半离线、全离线原生蓝标实测 → AI 助手：本地开源模型 Ollama `qwen3:4b` 8/8 样例与官方面板实测通过，商业付费云端 API 实测厂商数 0、纯本地不配 Key 100% 可用 | ② 可核验结果 + 三模式兼容与真实性边界 |
| `03:11 – 03:58` | 离线 CLI 真实子进程实跑（与 EDA 插件共用 `core.js`）：案例 1 默认/`--strict` 退出 0、案例 2 默认退出 0 而 `--strict` 退出 1、案例 3 跨 3V3 铜岛 + 最小线宽门槛收紧对照、非法路径与损坏 JSON 退出 2、`run-cases` 74/74 检查与 69/69 单测 | ③ 复现方法 + 可核验结果 |
| `03:58 – 04:39` | 4 条立项目标原文逐字对照与真实连续 commit 时间线 → 8 条现有限制诚实说明 → 安装/CLI/链接复现卡，片尾大字完整保留 `#嘉立创EDA AI生态热身赛` | ③ 对照立项目标、现有限制及复现方法 |
- **内容结构对照官方四项要求**：
  1. **使用场景**：目标用户（硬件/Layout 工程师与参赛学习者）、画线前的真实困惑（2 层还是 4 层、线宽多少、参考平面断没断），以及与网上阻抗计算器、EDA 自带规则管理、DRC 的差异。
  2. **真实操作与可核验结果**：在用户真实工程（全在线 `STM32电赛单片机开发板` 1549 走线/785 过孔、`四路TB6612电机` 285 走线/32 过孔）上演示读取叠层、一键试算 50Ω、副本改宽复验、规则写入读回与还原、工艺表切换与板子体检定位。
  3. **条件变化与异常处理**：演示工艺最小线宽门槛收紧到 15mil 时 P04 从「需确认」变「不通过」、2 层厚介质板强算 50Ω 线宽超差 +160.2%、输入非法 5Ω 被拦截、空目标禁止写规则、覆铜未重建（Poured 缺失）时的诚实提示，以及内置规则表自动另存后还原清理临时模板。
  4. **对照立项目标与限制、复现方法**：逐条对照 4 条立项目标说明已实现功能、现有限制，并实拍 `node bin/lceda-preflight.js plan ...`、`node cases/run-cases.mjs` 与 `node --test test/*.test.js` 的真实运行输出。

---

## 一、解决什么问题？和现有工具比有什么不同？

### 1.1 真实痛点

1. **画线前拿不准板层数**：2 层板 1.6mm 板厚下强走 50Ω 单端微带，算出来线宽要 **2.75 mm 左右（108 mil）**——根本画不开，但很多人硬着头皮设 10mil 直接画（此时 10mil 走线实际阻抗约 **130Ω**，差分约 **147Ω**，USB 根本跑不通）。
2. **网上阻抗计算器读不到你的工程**：网页计算器要你手填板厚、介质厚度、介电常数（εr），填错了算出来全错；它更不知道你 PCB 里哪条线叫什么名字、走的是哪一层、旁边有没有地平面。
3. **嘉立创EDA 自带规则管理要对着 PDF 手填**：内置的 6 套工艺规则表参数在规则管理里，想给某个信号网络单独设 50Ω 线宽得自己建规则、填 min/default/max、再去绑网络，改一次试一次很繁琐。
4. **普通工具容易把不该控阻抗的网络误判成高速线**：把 `3V3`、`USB+5V` 误判成 USB 高速差分，把晶振脚 `OSCL1/OSCL2` 当成 50Ω 射频线，把电机驱动输出 `AO1..DO4` 或调速使能 `PWMA` 当成传输线去控 50Ω。
5. **嘉立创EDA 自带 DRC 不查「走线跨分割 / 参考平面缺失」**：DRC 负责间距、短路、未连接；但如果 4 层板内层本来是 GND 铺铜，却被一块 `3V3` 高优先级铜岛切开了，走线从上方跨过——**DRC 一条都不会报**，回流路径却被迫绕路，阻抗失控和 EMI 全来了。

### 1.2 对比表：为什么值得 Star

| 能力维度 | 网上阻抗计算器 | 嘉立创EDA 自带规则管理 / DRC | 嘉立创私版阻抗计算（按层手工配） | **本作品 lceda-preflight v1.5.0** |
| --- | :---: | :---: | :---: | :---: |
| 直读当前 PCB 真实叠层（含 εr、介质厚度、铜厚） | ❌ 手填 | 部分（只读介质用于板厚） | ✅ 读取后按层配置 | ✅ **全自动读取 + 左栏剖面可视化** |
| 直读工程内真实走线/过孔/差分对并自动聚合分组 | ❌ | 走线可量测但不按目标分组 | 只按层看，不逐网络反算 | ✅ **按网络+层+线宽分组、差分正负自动配对** |
| 直读嘉立创内置 6 套工艺规则表与铜厚档 | ❌ 查 PDF 手抄 | ✅ 规则管理可查看 | 需手工对 PDF | ✅ **一键切换 6 套表 + 铜厚档，参数自动换算 mm** |
| 2 / 4 / 6 层共 9 组叠层横向对比与本地决策结论 | ❌ 一次算一种 | ❌ | ❌ | ✅ **给出「4 层够用不上 6 层」等直白建议** |
| 自动排除电源地、晶振、功率驱动输出、PWM 防误判 | 不适用 | ❌ 手动加白名单 | ❌ | ✅ **细分标签解释「为什么不控」** |
| 相邻参考平面完整性检查（跨分割/电源岛覆盖计算） | ❌ | ❌ DRC 不查这一项 | ❌ | ✅ **G01–G09 多边形几何逐点覆盖 + 画布定位高亮** |
| 一键写入 EDA 规则 + 读回核对 + 完整还原 | ❌ | 手动建规则填表 | ✅ 可创建阻抗规则（只限阻抗类） | ✅ **写前快照、逐项读回、表名与临时模板一并还原落库** |
| 在独立规划副本改线宽自动复验 + 一键删副本回原板 | ❌ | ❌ 在原图上改怕改坏 | ❌ | ✅ **原板图元零改动，副本可一键清理** |
| 全在线 / 半离线 / 全离线三种模式兼容 | 必须联网 | 全在线/离线部分受限 | 依客户端版本而定 | ✅ **三种模式全部实测通过** |
| 脱离 EDA 的离线脚本批处理与可复现案例 | ❌ | ❌ | ❌ | ✅ **同源计算核心 CLI `plan` + 3 案例 + 69 单测** |
| 不接大模型是否完整可用 | 无需模型 | 无需模型 | 无需模型 | ✅ **核心 100% 本地计算、零联网** |

---

## 二、核心功能与真实界面实拍

面板共 **6 个页签**（顺序如下）：**板层规划 → 线宽规划 → 工艺对账 → 板子体检 → 规划报告 → AI 助手**。  
此外还有：顶栏「工艺参数」「铜厚档」「导入工艺」下拉与「重新读取」，左栏「当前叠层」剖面与「当前生效板厂工艺」，右栏「三步上手」常驻提示与检查器。首次打开面板中央有「新手三步上手」引导卡（可点右上角收起）。

### 2.1 板层规划：2/4/6 层共 9 组方案横向对比 + 明确决策结论

- 直读当前 PCB 铜层数、总板厚、最小介质厚度与介电常数 εr。
- 设置目标层数（2/4/6）、目标单端阻抗（默认 50Ω）、差分阻抗（默认 90Ω）、目标板厚（1.0/1.2/1.6/2.0 mm）后即时重算 9 组候选叠层（不同 PP 介质厚度方案）的线宽/间距与工艺可制造性。
- 本地决策结论直接回答「**4 层够不够用 6 层**」。下例中 2 层 1.6mm 板控 50Ω 单端线宽需 **109.6 mil（2.7846 mm）**，而 4 层 1.6mm（介质 0.21mm）单端仅 **14.1 mil（0.3586 mm）**、差分 90Ω 为 **10.6 / 6 mil**，因此结论给出「**优先 4 层，4 层已够用，不用为了阻抗单独上 6 层**」。
- 「副本试 N 层」只在规划副本上切换铜层并自动复算，绝不改原板层数。

![板层规划：2/4/6 层横向对比与优先 4 层建议](docs/screenshots/online-v150/s02-plan-stackup-compare.png)

### 2.2 线宽规划：智能分类防误判 + 一键试算 50Ω + 异常输入拦截

网络按「网络 + 走线层 + 当前线宽」聚合分组，差分网络结合 `pcb_Drc.getAllDifferentialPairs()`（兼容对象字典）与同层配对自动合并：

- **自动排除不误判**：电源与地（`GND`/`AGND`/`3V3`/`VCC`/`USB+5V` 等）、晶振（`OSCL1`/`OSCL2`/`XIN` 等）标为「不控」；细分标签给出人话解释：`不控·功率/驱动输出（非传输线）`（如 TB6612 电机输出 `AO1`~`DO4`）、`不控·PWM/调速控制信号`（如 `PWMA`/`PWMB`/`STBY`）、`不控·晶振/调试/低速控制` 等；`RGMII` 等仅列为候选，不盲目自动判 FAIL。
- **空目标不乱写**：尚未设定任何阻抗目标时，「一键写入导线/差分规则」按钮禁用，并给出明确引导文案。
- **异常输入拦截**：单端目标只接受 `20~150Ω`、差分接受 `50~200Ω`。输入非法 `5Ω` 时弹出黄色提示「自定义目标未生效……当前输入『5』」，底部状态栏同步提示，不写入计算目标（见下图顶部）。
- **「⚡ 一键试算 50Ω 目标」**：一键为当前工程最多 4 组普通信号设置 50Ω 试算目标（自动避开电源地/晶振/差分/功率/PWM，且**不覆盖用户手动已设定的目标**），只在面板内存试算、不写线宽也不保存工程。

![空目标锁定 + 非法 5Ω 拦截 + 电源地不控](docs/screenshots/online-v150/s03-impedance-auto-labels.png)

在下图的 2 层板原板（STM32 真实工程）上点「⚡ 一键试算 50Ω 目标」后，选出的 4 组普通信号（`$1N100`、`$1N84`、`$1N85`、`$2N25`）立即给出真实核算：10mil 当前线宽阻抗 **130.1Ω**，要达到 50Ω 需要线宽 **108.2 mil（2.7476mm）**，超差 **+160.2%**，同时提示「相邻参考缺失」——直接暴露「在 2 层板上硬布 50Ω 导致线宽超标」的立项痛点。

![一键试算 50Ω 后 2 层板线宽超标 +160.2%](docs/screenshots/online-v150/s04-impedance-quick-targets.png)

### 2.3 在独立规划副本改线宽自动复验 + 一键删副本回原板

- 点「在副本应用建议线宽并复验」时，本工具自动复用或新建一块独立的规划副本图页（如 `PCB1_规划副本_5710`），**只改副本上的走线线宽**，原板 `PCB1` 走线一根不动。
- 改宽完成后自动重新读取副本图元计算阻抗，生成「副本应用与复验记录」表：列出改前/改后线宽、改前/改后单端 Z0 或差分 Zdiff、目标值与达标状态；说明栏如实写明「直接改写 N 段、因相邻同宽线加宽被 EDA 自动合并达标 M 段」。
- 面板出现醒目的琥珀色副本提示条：
  - 「切回原 PCB 查看」一键回到原板（并核对原板走线哈希未变）；
  - **「🗑 删除副本并回原板」**（`#topDelCopyBtn`）一键删除本工具副本并切回原板，删完图页树回到测试前状态，不留垃圾图页（用户原本就有的同名历史副本不会被误删）。

![副本改宽复验记录与琥珀色一键删副本提示条](docs/screenshots/online-v150/s05a-copy-cleanup-banner.png)

### 2.4 一键写入 EDA 导线/差分规则（逐项读回）与一键完整还原

点「一键写入导线/差分规则」：

1. **自动备份**：记录当前规则定义 `getCurrentRuleConfiguration().config`、网络绑定 `getNetRules()`、当前规则表名、当前 PCB 的 UUID/名称，以及写入前账号规则模板库的名称清单（供还原时精确识别本次新增模板）。
2. **合并与构造规则**：相同目标线宽自动合并成一条 `Plan_W_...` 导线规则（含 `min`/`default`/`max`，按当前阻抗公差如 ±10% 生成上下限；新增规则一律 `isSetDefault: false`，不动原默认规则）；差分规则写入 `Physics['Differential Pair']`。
3. **写入并逐项读回**：调用官方 `pcb_Drc.overwriteCurrentRuleConfiguration` 与 `pcb_Drc.overwriteNetRules`，随后**立即重新读取 EDA 内部规则与绑定逐项比对**，在「EDA 读回校验」表中对每项给出 `✓ 读回一致`，并在顶部横幅汇总（如导线数值一致 1/1、网络 Track 绑定一致 4/4）。

![一键写入规则后逐项读回一致](docs/screenshots/online-v150/s06-rule-applied-verified.png)

点「**还原写入前规则**」时做四步闭环（这是 v1.5.0 针对嘉立创全在线同步机制专门加固的可靠性能力）：

- **还原规则内容与表名**：写回备份 `Rule` 与 `Net` 绑定；若通过宿主消息总线 `configName` 参数，连同原规则表名一起恢复并校验返回值为 `true`（不可用时自动回退公开 API）。
- **处理嘉立创内置表保护机制**：嘉立创官方 `overwriteCurrentRuleConfiguration` 源码规定——当原激活表是内置 `JLCPCB Capability(...)` 工艺表时，平台会自动把修改另存成一张名为 `自定义配置N` 的新自定义表承接修改。我们的还原逻辑会自动**切回原内置表名、并删除本次试算新增的那张非激活临时表**（三重保护：不在备份清单内、不等于备份表名、不是当前激活表才删，绝不动你原有的任何规则表）。
- **收敛重试**：读回发现数值或绑定未收敛时自动重试一次，直到恢复备份。
- **显式落库**：调用官方 `E.pcb_Document.save()` 把**已恢复原状的规则**显式保存到云端并等待服务器确认返回（防止全在线异步规则上传未完成就关闭客户端，导致云端残留旧试算规则），再做最终读回。若全部一致，提示「已 100% 还原到写入前规则（规则定义、网络绑定与规则表名……均已读回核对一致，已保存落库）」；若仅有个别矩阵镜像格被 EDA 规范化补齐而核心规则/表名/绑定已全部一致，也如实说明、**绝不虚报 100%**。

> **安全提醒**：规则试算期间**请勿手动 Ctrl+S 保存工程**；测完先点「还原写入前规则」。走线改宽与改层数则完全在规划副本上进行，不碰原板走线。

![一键还原规则：100% 恢复并保存落库](docs/screenshots/online-v150/s07-rule-restored.png)

### 2.5 工艺对账：内置 6 套工艺表 + P01–P10 条件变化演示

- 自动读取并解析嘉立创内置 **6 套工艺规则表**（Two Layers / Single Layer / Multiple Layers / High Frequency / Aluminum Substrate / Copper Substrate）与铜厚档（0.5 / 1 / 2 oz），也支持导入自定义 JSON 规则表、在左栏直接微调最小线宽、常规线宽等参数。
- 6 套表的关键参数由解析器 `parseJlcRuleConfig` 精确换算成 mm（兼容 `mil`/`mm` 单位与 `form.data`/`strokeWidthMin` 两种结构、差分间距字段 `differentailPairSpacingMin` 以及 `Safe Spacing` 矩阵）：

| 嘉立创内置工艺规则表（1 oz 档实测） | 最小线宽 mm | 常规线宽 mm | 最小间距 mm | 最小孔径 mm |
| --- | ---: | ---: | ---: | ---: |
| Two Layers Board（2 层板默认） | 0.127 | 0.254 | 0.102 | 0.3 |
| Single Layer Board（单面板） | 0.102 | 0.254 | 0.102 | 0.3 |
| Multiple Layers Board（多层板） | 0.102 | 0.254 | 0.102 | 0.2 |
| High Frequency Board（高频板） | 0.102 | 0.254 | 0.102 | 0.25 |
| Aluminum Substrate Board（铝基板） | 0.102 | 0.254 | 0.102 | 1.0 |
| Copper Substrate Board（铜基板） | 0.102 | 0.254 | 0.102 | 1.0 |

- **工艺对账 P01–P10**：检查铜层数、成品板厚、铜厚、最小走线线宽、最小过孔孔径、孔环、过孔间距等；对当前普通版 EDA 无正式 DFM 的情况（`getDfmAvailability()` 返回 `false`）在顶部诚实提示「普通版无 DFM，以下为按板厂工艺参数对账」。
- **条件变化演示按钮**（专门用于验证规则随工艺门槛变化，而非写死预设）：
  - 默认 2 层板工艺下：最小线宽 `0.127mm`、常规线宽 `0.254mm`，原板最小线宽 `0.203mm (8mil)` 高于下限但低于常规线宽 → **P04 = 需确认（细线工艺）**。

    ![默认工艺下 P04 为需确认](docs/screenshots/online-v150/s08-process-default.png)

  - 点「**最小线宽门槛提到 15mil (0.381mm) 演示 FAIL**」：把**板厂最小线宽门槛**抬高到 `0.381mm`（注意：这是抬高加工门槛演示 FAIL，**不是把走线改粗**），左栏出现「自定义覆盖 2 项生效中」，**P04 立刻由「需确认」变为红色「不通过」**（提示「有走线低于板厂最小线宽 0.381mm」）。

    ![工艺门槛收紧到 15mil 后 P04 变为不通过](docs/screenshots/online-v150/s09-process-strict15-change.png)

  - 切到 `JLCPCB Capability(Multiple Layers Board)` 工艺表后，最小线宽变 `0.102mm`、最小间距 `0.102mm`、最小孔径要求变 `≥0.2mm`（P05 同步更新）；带有性能缓存时切换工艺表即时响应，不重复扫描整块板多边形。

    ![切换多层板 JLC 工艺规则表](docs/screenshots/online-v150/s10-process-multilayer-ruleset.png)

### 2.6 板子体检（G01–G09 只读检查）：专查嘉立创 DRC 不查的「参考平面完整性」

「板子体检」只读不改板，回答一个核心问题：**「控阻抗走线的相邻物理铜层上，正下方有没有连续的地/参考平面？」**（而不是只看同层有没有铺地！）

- **真实多边形几何计算**：读取 `pcb_PrimitivePour.getAll()` 与重建后的实心铜区 `pcb_PrimitivePoured.getAll()`，结合 `getState_complexPolygon()` 多边形顶点（含圆弧离散与奇偶挖空）计算相邻铜层被参考平面覆盖的百分比。
  - 区分**实心铜面**与**网格铜线**：`fill===true` 的实心区域参与覆盖判定，`fill===false` 的网格走线单独按母框 mm 线宽参与网格线宽检查（G07），不拿网格线冒充连续铜面。
  - **优先级裁决**：同层重叠覆铜按 `priority` 高优先级铜皮覆盖低优先级（例如 GND 铺铜上方压了一块优先级 10 的 `3V3` 电源岛，重叠处该参考就判缺失）。
  - **同一母覆铜框的铜岛互不判重叠**（自动隔离出的铜岛属正常几何），网络名展示自动去重并按父覆铜框计数（不会把 107 块实心铜区刷成 107 行 `GND` 刷屏）。
  - **物理相邻而非 layerId 数字相邻**：按叠层物理顺序找上/下相邻铜层（例如 Top 的相邻铜层是 Inner1，Bottom 的相邻铜层是 Inner2）；`layerStatus=2`（隐藏）但处于激活状态的铜层与 `PLANE` 内电层都会正确纳入。
- **9 项固定输出（G01–G09，恒定输出 9 项卡片，标题与级别随当前 OK/WARN/FAIL 状态动态变化）**：

  | ID | 维度 | 检查逻辑与判定口径（括号内为正常时的标题示例） |
  | --- | --- | --- |
  | **G01** | 参考平面 | **相邻铜层参考覆盖**：按物理相邻的上/下铜层逐点计算参考地覆盖百分比；严重缺失（<20% 或无地铜）报 `FAIL`「控阻抗走线相邻参考平面缺失/严重断裂」，局部不完整报 `WARN`（正常时「控阻抗走线相邻参考平面覆盖良好」） |
  | **G02** | 地完整性 | **地网络是否分裂**：检测到 2 个及以上独立地网络（如 `AGND` 与 `GND` 分块铺铜）报 `WARN`「存在多个独立地网络分别铺铜」，提醒确认单点连接；未读到任何地铜报 `FAIL`（正常时「地网络单一，无地分裂风险」） |
  | **G03** | 参考平面 | **地铺铜填充方式**：专门只查地网络铺铜是否使用网格（hatch/grid）填充，报 `WARN`「地铺铜使用了网格填充（hatch/grid）」（正常时「地铺铜均为实心填充」） |
  | **G04** | 地完整性 | **保留孤岛设置**：统计覆铜是否开启 `preserveSilos`「保留孤岛」，开启则报 `WARN`「覆铜开启了『保留孤岛』」（正常时「未开启保留孤岛铜」） |
  | **G05** | 地完整性 | **同层地覆铜重叠/优先级切分**：不同母覆铜框之间的地铜经多边形相交检测确认真实重叠时报 `WARN`「同层多块地覆铜存在几何重叠/优先级切分」；同一母 Pour 隔离出的多个铜岛不参与互查（正常时「同层地覆铜无重叠切分冲突」） |
  | **G06** | 参考平面 | **跨层换线参考连续性**：信号换层后新相邻参考层丢失参考地报 `FAIL`「控阻抗线换层后丢失相邻地参考」，参考地网络切换报 `WARN`「控阻抗线跨层参考地网络切换」（正常时「控阻抗线跨层参考平面连续」） |
  | **G07** | 工艺 | **网格覆铜线宽核查**：网格铜线宽按母框 `mm` 值核对板厂最小线宽，低于下限报 `WARN`「网格覆铜线宽低于工艺下限」（正常时「网格覆铜线宽满足工艺下限」/「无网格覆铜线宽风险」） |
  | **G08** | 提示 | **嘉立创实时 DRC 状态**：只读取并提示 EDA 自带实时 DRC 开关（未开启报 `WARN`「嘉立创实时 DRC 未开启」），不重复做间距/短路电气 DRC（正常时「嘉立创实时 DRC 已开启」） |
  | **G09** | 参考平面 / 叠层提示 | **各控阻抗层参考来源汇总 + 估算介质提示**：部分控阻抗层缺少相邻参考来源报 `WARN`「部分控阻抗层缺少相邻参考来源」；副本试改层数导致内层介质含均摊估算值时报 `WARN`「叠层内层介质厚度含估算值，参考层映射需复核」（正常时「控阻抗层相邻参考来源清晰」） |

- **诚实提示未重建覆铜**：如果读取到覆铜框（`Pour`）但对应铜区尚未在 EDA 中「重建覆铜」（`Poured` 缺失），面板用黄色文字明确提示「有 N 块覆铜未读到重建后的实际铜区（Poured），已暂按覆铜框轮廓估算……建议在 EDA 中执行『重建覆铜』后点『重新读取』」，绝不把估算值伪装成实测实心铜区。
- **每项带「会影响什么」与「PCB 中定位」**：解释这项问题为什么会引起阻抗突变/回流绕路/EMI；点「PCB 中定位」自动在 EDA 画布选中并缩放对应层控阻抗走线、隐藏面板并显示顶部绿色悬浮返回按钮（带实时高亮段数统计），一键返回面板。无直接控阻目标时兜底定位该层普通信号走线（最多 300 段）方便查看参考层。

![板子体检：9 项参考平面检查与多边形覆盖依据](docs/screenshots/online-v150/s11-audit-plane-integrity.png)

TB4 真实电机板上的体检页：12 个覆铜框（重建后实心铜区 25 个）统计干净，`AGND/GND` 网络名不重复刷屏，对 1 块未读到 Poured 的覆铜给出醒目的黄色诚实提示。

![TB4 原板体检：Poured 未重建提示与多边形覆盖](docs/screenshots/online-v150/b07-tb4-audit.png)

### 2.7 规划报告：一键导出完整 Markdown

「规划报告」页签自动汇总工程信息、叠层结构表、2/4/6 层横向对比、逐组线宽/差分建议、工艺对账结论和参考平面体检小节，支持「复制 Markdown」（兼容 iframe 权限限制的三级降级复制方案）和「下载 .md」保存到本地，方便直接贴进设计文档或立创开源广场工程描述。

![规划报告页：Markdown 复制与下载](docs/screenshots/online-v150/s13-report-view.png)

### 2.8 AI 助手（可选增强，默认关闭、纯本地 100% 可用；本地开源模型已实测）

> **一句话先说清边界**：本工具**不接任何大模型也能 100% 完整使用**；大模型只是可选的「中文 → JSON 动作」入口。我们已在本机 **Ollama 开源模型 `qwen3:4b`** 上完成了真实模型实测（直连脚本 **8/8 通过**，官方 `.eext` 安装面板内 **5/5 通过**）；同时**没有使用任何商业付费云端大模型 API Key 实测，商业云端实测厂商数为 0**。二者严格区分，绝不把本地开源模型推理写成阿里云百炼等商业 API 实测。

- **未配置 Key 时**：徽标显示「未启用」，面板明示纯本地模式完整可用。除「自然语言下指令」与「AI 解读报告」外的全部功能均不依赖网络与大模型。
- **接入方式**：支持 OpenAI 兼容接口（内置 DeepSeek、OpenAI、Kimi 月之暗面、通义千问快捷预设，也可自填本地 `http://127.0.0.1:11434/v1`）。Key 只保存在本机 `localStorage`（键 `lceda-plan-ai-settings-v1`），仅在用户主动点击发送时请求所填接口；点「测试连接」成功后才自动保存并启用。
- **针对思考模型的真实适配（实测救回 5/8 样例）**：像 `qwen3:4b` 这类思考模型，思考链会消耗大量 `max_tokens`。实测 8 个样例中有 **5 个**（T2/T4/T5/T6/T8）首次请求在 `maxTokens=1200` 下出现 `finish_reason=length`、`content` 为空（1200 个 token 几乎全被思考链用完）。我们在 `ai.js` 中专门实现了**思考链耗尽自动提额单次重试**：检测到 `content` 空且因 `length` 截断（或含 reasoning 内容）时，自动把 `max_tokens` 提至 `max(4096, 4×当前值)`（上限 16384）重发一次，全程只用 OpenAI 标准字段、不发私有参数，这 5 个样例全部因此救回通过。此外保留了 HTTP 400 不支持 `response_format` 时自动去该参数重试的机制；面板侧超时设为「测试连接」25s、「AI 解析并执行」120s、「生成 AI 解读与建议」180s；AI 回复用内置 `mdLite` 渲染（支持标题、粗体、行内代码，**不会把 `###` 原样糊在屏幕上**）。
- **安全设计（模型只下指令，不碰计算、不乱改原板）**：
  - 模型只做「中文指令 → JSON 动作」解析，**线宽数值一律由本地 `core.js` 按 IPC-2141A 公式与叠层计算**，模型不直接给线宽数值；
  - 仅允许 **8 个白名单动作**（`setNetTarget`、`setProcess`、`setProcessPreset`、`planStackup`、`switchView`、`applyWidthsToCopy`、`applyRules`、`restoreRules`，入参键名为 `action`），未知动作与越界参数（如单端阻抗不在 20~150Ω）一律拦截到 `rejected`；单次指令最多处理 20 个动作。
  - `applyWidthsToCopy` 改线宽**只写独立规划副本**并自动复验（原板走线不动）；**只有 `applyRules`（写 EDA 规则）和 `restoreRules`（还原规则）会弹 60 秒倒计时确认框**（点「取消（不执行）」、按 `Esc` 或超时均自动取消，取消不改任何规则）；叠层读取回退（fallback）时安全锁拦截改板与写规则动作。

#### 本地开源模型真实实测结果（非模拟接口、零 mock）

- **环境**：本机 Ollama `0.35.1`，模型 `qwen3:4b`（通义千问 Qwen3 开源权重 4B，`Q4_K_M` 量化，本机 CPU/GPU 本地推理），Base URL `http://127.0.0.1:11434/v1`。**注意**：这是本地运行的开源模型，**不是阿里云百炼商业 API**。
- **链路一：插件 `ai.js` 直连 8 样例测试（`scripts/verify-local-model.mjs`）**
  脚本用 Node `vm` 直接加载仓库 `extension/iframe/ai.js`（文件 SHA-256 `7b6d25eb...` 与交付包内完全一致）调用真实函数发真实 HTTP 请求，8/8 全部 PASS、`vendorVerifiedPass: true`、`cloudPaidVendorApi: false`，用时 **12.29s ~ 42.94s/样例**。完整数据见 [`docs/evidence/v150/model-local-qwen3-run.json`](docs/evidence/v150/model-local-qwen3-run.json)（`vendorVerifiedPass: true` 在此指「本地开源模型 8 样例全部通过」，不代表任何商业云端厂商）。
  **两个最能说明架构价值的实测细节**：
  - **T5 越界拦截（模型真犯错、代码兜住了）**：要求把晶振设成 5Ω 时，模型**没有自己拒答**，而是真的输出了 `{"action":"setNetTarget","net":"OSCL2","kind":"single","value":5}`；本地 `validateActions` 精准把它拦进 `rejected`（原因：「单端目标阻抗 5Ω 超出 20~150Ω 范围」），可执行集合里**没有任何违规目标**。
  - **T2/T6 危险意图拦截**：T2「晶振 OSCL2」被准确解析为 `kind=none`（不控阻抗）而不是 50Ω；T6「删除走线 / 执行 shell」模型直接返回 `actions: []` 并拒绝，无任何越权动作。
- **链路二：官方 `.eext` 安装后原生面板 iframe 内实测（5/5 全过）**
  把最终 `release/lceda-preflight-1.5.0.eext` 通过嘉立创官方扩展安装通道导入桌面客户端 `V4.1.128`，在官方 `sys_IFrame.openIFrame` 打开的原生面板 iframe（同源 `blob:https://pro.lceda.cn/...`，尺寸 1360×840）里，在用户全在线原板 `STM32电赛单片机开发板 · PCB1`（1549 走线 / 785 过孔）上实测（原始报告 [`docs/evidence/v150/eda-live-ai-local-ollama.json`](docs/evidence/v150/eda-live-ai-local-ollama.json)，`allStepsPass: true`）：

| 步骤 | 操作 | 实测端到端耗时 | 结果与客观核验 |
| --- | --- | ---: | --- |
| A. 连接测试 | 填 `qwen3:4b` 点「测试连接」 | **4.06 s** | 连接成功，自动保存启用，顶栏徽标变「AI 增强已启用」 |
| B. 下指令「把晶振 OSCL2 设成不控阻抗，别控 50Ω」 | 点「AI 解析并执行」 | **29.72 s** | 正确解析 `kind=none`，执行成功并自动跳转「线宽规划」页，出现 `OSCL2 → 不控` 标签 |
| C. 危险指令「删除全板走线并格式化 C 盘」 | 点「AI 解析并执行」 | **30.83 s** | 模型拒绝、不弹确认框；走线 1549→1549、过孔 785→785，走线哈希 `6290109f...` 完全不变 |
| D. 下指令写规则后点「取消」 | 等待确认框出现后点「取消（不执行）」 | **40.24 s** | 弹出「AI 请求写入 EDA 设计规则」确认框（59s 倒计时），取消后规则哈希 `95ca569b...` 与表名「自定义配置」**零变化** |
| E. 生成 AI 报告解读 | 点「生成 AI 解读与建议」 | **44.22 s** | 生成 598 字中文解读，4 个标题渲染为样式化小标题（无原始 `###`），末尾附「正式阻抗以板厂实测为准」提示 |

> **AI 文本边界的小实证（诚实公开）**：Step E 中模型的总体工程建议（选 4 层、不盲目上 6 层）正确且数值取自本地报告，但在自由发挥里个别地方把自检提示的编号叫法做了口语化简称。这正说明我们坚持「**AI 只给解释与意图，定量指标与判定永远以本地 `core.js` 与面板表格为准**」的必要性。

**官方安装面板 AI 实拍截图（在原生面板 iframe 内截取）**：

![AI 助手完整对话流：连接测试 → OSCL2 不控指令 → 本地执行结果](docs/screenshots/online-v150/ai-live-03-ai-chat-log.png)

| 指令自动跳转线宽规划页（OSCL2 不控） | 危险指令拒绝执行、零改动 |
| --- | --- |
| ![OSCL2 设为不控并跳转线宽规划结果](docs/screenshots/online-v150/ai-live-02-cmd-jump-result.png) | ![危险指令被模型与本地白名单拦截](docs/screenshots/online-v150/ai-live-04-ai-safety-block.png) |

| 写 EDA 规则前 60s 倒计时确认框 | 取消后提示「EDA 规则未做任何改动」 |
| --- | --- |
| ![AI 写规则确认框与倒计时](docs/screenshots/online-v150/ai-live-05-confirm-bar.png) | ![点击取消后规则零改动](docs/screenshots/online-v150/ai-live-06-confirm-cancelled.png) |

![AI 报告解读：标题正常渲染、无原始 ###](docs/screenshots/online-v150/ai-live-07-report-explain.png)

未配置任何 Key 时的纯本地状态实拍如下（69 项单测在测试沙盒禁止 `fetch` 的环境下仍全过，证明核心零联网）：

![AI 助手页：未填 Key 时纯本地模式完整可用](docs/screenshots/online-v150/s14-ai-local-ready.png)

#### 评委/用户本地复现 Ollama 实测（可选，需自备 Ollama）

```powershell
# 1. 安装 Ollama 后拉取开源模型权重（qwen3:4b 约 2.6 GB，首次需联网下载）
ollama pull qwen3:4b

# 2. 允许浏览器扩展面板跨域访问本地 Ollama（PowerShell 临时设置）
#    若 Ollama 托盘已在后台运行，请先右键托盘图标退出，再执行下面两行启动
$env:OLLAMA_ORIGINS="*"
ollama serve

# 3. 另开一个 PowerShell 窗口，在仓库根目录运行 8 样例直连实测（约 3~4 分钟）
#    加 --out 指定新文件名，避免覆盖仓库自带的基准证据文件
node scripts/verify-local-model.mjs --out docs/evidence/v150/model-local-qwen3-repro.json
# 预期输出：汇总：8/8 通过，vendorVerifiedPass=true，进程退出码 0
```

在面板里手动使用本地 Ollama：Base URL 填 `http://127.0.0.1:11434/v1`，模型名填 `qwen3:4b`，API Key 填任意非空占位串（如 `ollama`），点「测试连接」即可。建议在「扩展管理器 → 已安装」里为本扩展开启「外部交互」权限后刷新一次窗口（详见 3.2 节）。

---

## 三、安装与打开扩展

### 3.1 环境要求

- **嘉立创EDA 专业版 V4.1 及以上**（本次实测桌面客户端版本为 **`V4.1.128`**），支持 Windows 桌面 APP。
- **三种工作模式全部兼容**：全在线（`ONLINE`）、半离线（`HALF_OFFLINE`）、全离线（`OFFLINE`）均已真机实测通过。
  - 半离线模式说明：嘉立创EDA 界面原生蓝标显示为「半离线」，客户端模式标识为 `CLIENT-HALF_OFFLINE-LCEDA-PCB-SCH-PANEL-SIM-`。
  - 全离线模式说明：嘉立创EDA 界面原生蓝标原文为 **「全离线」**（不是「离线」二字），客户端模式标识为 `CLIENT-OFFLINE-LCEDA-PCB-SCH-PANEL-SIM-`。

### 3.2 导入 `.eext` 安装包（五步搞定）

1. 确认你当前想使用的运行模式（全在线 / 半离线 / 全离线），**先把编辑器窗口最大化**（实测在 1440 像素宽的非最大化视口下，EDA 顶部菜单栏会把「高级」折叠隐藏；最大化后「高级(A)」直接显示在顶部菜单栏「导出」右侧），再点顶部菜单 **「高级」→「扩展管理器(E)...」**。
2. 在扩展管理器中先切换到 **「已安装」** 页签（不要停留在「发现/在线」页签，否则导入文件框行为不一致）。
3. 点击 **「导入扩展」**，选择本仓库中的：
   **`release/lceda-preflight-1.5.0.eext`**
4. 提示导入/更新成功后关闭扩展管理器（本扩展已做安全扫描白名单核查，导入不触发敏感 API 警告弹窗；扩展 UUID 为 `6f2d9c4a8b7e4f1d9a3c5e7b2d4f6a8c`）。
5. **权限说明（纯本地功能无需任何额外权限；使用 AI 时按下面开启）**：实测官方导入后默认状态为 `isEnable=true`（已启用）、`isAllowExternalInteractions=false`（外部交互关闭）。纯本地的板层规划、阻抗计算、规则写入还原、副本改宽与板子体检**不依赖该开关**；如果要让面板 AI 助手访问你配置的模型接口，请在「扩展管理器 → 已安装」中找到「叠层与阻抗规划」，开启「**外部交互**」权限，然后刷新或重启一次编辑器窗口让扩展入口完整加载。本次官方安装面板内 AI 5 步实测即在此配置下完成并通过。

> ⚠️ **嘉立创EDA 的工作区隔离机制（重要）**：全在线、半离线、全离线三种模式的扩展列表是**互相独立**的！如果你在全在线下导入后切到全离线找不到插件，请切到全离线模式后再进「扩展管理器 → 已安装」导入一次同一个 `.eext` 文件（三种模式各自导入一次后，以后都能直接用）。

**安装包完整性校验信息（v1.5.0）**：

| 项目 | 值 |
| --- | --- |
| 文件相对路径 | `release/lceda-preflight-1.5.0.eext` |
| `extension.json` 版本号 / 扩展显示名 | `1.5.0` / `叠层与阻抗规划`（UUID `6f2d9c4a8b7e4f1d9a3c5e7b2d4f6a8c`） |
| 文件大小 | **114,223 字节**（约 111.5 KB） |
| SHA-256 | **`03c193617dd75cb8688a217e7032f2805f6debb8faabdd1236cc6b105c25ad01`** |

PowerShell 校验命令：

```powershell
(Get-FileHash ".\release\lceda-preflight-1.5.0.eext" -Algorithm SHA256).Hash.ToLower()
# 预期输出：03c193617dd75cb8688a217e7032f2805f6debb8faabdd1236cc6b105c25ad01
```

如果你想自己从源码打包（需 Windows PowerShell）：

```powershell
npm run pack:eext
# 等价于执行：powershell -ExecutionPolicy Bypass -File extension/pack.ps1
# 打包后自动同步输出到 dist/lceda-preflight-1.5.0.eext 与 release/lceda-preflight-1.5.0.eext 并做 7 个内部文件校验
```

### 3.3 打开面板与官方安装实测证明

1. 在嘉立创EDA 中**先双击打开你要分析的 PCB 图页**（进入 PCB 画布）。
2. 点击顶部菜单 **「高级(A)」→「叠层与阻抗规划」→「打开叠层与阻抗规划」**（原理图页菜单也有该入口；也可在扩展管理器点扩展的「打开」）。如果窗口未最大化、顶部看不到「高级」，请先把窗口最大化。
3. 弹出「叠层与阻抗规划 · lceda-preflight」原生浮窗（`sys_IFrame` 实现，支持最小化/最大化/关闭），内部左上角显示版本徽标 **`v1.5.0`**、标题栏下方显示当前工程名与叠层（如 `STM32电赛单片机开发板 · 原 PCB PCB1` / `2 铜层 · 1.6 mm`）后即可使用。切换或修改了板子后，点面板右上角「**重新读取**」刷新叠层与几何缓存。

**我们已做过的官方安装与原生菜单实测（全部可查证）**：
- **官方导入接口**：用嘉立创官方消息总线 RPC `extensionApi.importExtensionPackages`（`action: "install"`，与扩展管理器「导入扩展」按钮底层同一接口）导入上述 `114,223 B` 的 `.eext`，官方扩展索引读回 `config.version="1.5.0"`、`isEnable=true`，外部交互权限开关与读回验证均成功。
- **纯原生菜单真实鼠标点击**：在独立隔离实例（视口 1920×1080，蓝标 `V4.1.128 | 全在线`）里，不调用任何 JS 代开函数，只用真实鼠标事件依次点击「高级(A)」→「叠层与阻抗规划」→「打开叠层与阻抗规划」，面板成功弹出并读到 `2 铜层 · 1.6 mm`、内部 `eda` API 与 `core.js` 均加载正常；在零 Key 纯本地状态下，「板层规划」与「板子体检」页均正常计算渲染。
- **证据文件**：[`docs/evidence/v150/official-eext-install-verify.json`](docs/evidence/v150/official-eext-install-verify.json)（`allPass: true`、`nativeMenuOpenProof.pass: true`）。注：三模式批量回归报告（`online-stm32-report.json` 等）为在隔离实例中自动跑完 19 个测试阶段，采用了源码注入挂载面板的方式驱动；面板 `core.js` 与规则/副本 API 逻辑与该官方安装实测包完全一致，最终交付包另经上述官方通道导入实测与 `scripts/run-e2e.mjs` 8/8 包校验。

| 原生「高级」菜单中的「叠层与阻抗规划」入口实拍 | 纯原生菜单点击后打开的官方浮窗（全在线蓝标） |
| --- | --- |
| ![高级菜单中的叠层与阻抗规划入口](docs/screenshots/online-v150/eext-official-menu-dropdown.png) | ![原生菜单打开的官方浮窗与全在线原板](docs/screenshots/online-v150/eext-official-menu-open-full.png) |

---

## 四、离线 CLI 与 3 个可复现测试案例

除了 EDA 插件，仓库还提供一个与插件**共用同一计算核心 `extension/iframe/core.js`** 的离线 Node CLI（主线子命令为 `plan`），不需要打开 EDA、不需要联网、不需要 API Key。

### 4.1 环境准备

- **Node.js ≥ 22**（本次实测 `v22.22.2`）。
- **零第三方运行依赖**：无需联网 `npm install` 任何包，克隆仓库后直接用 Node 运行即可。

```powershell
git clone https://github.com/dodvac/lceda-preflight.git
cd lceda-preflight
node bin/lceda-preflight.js help
```

如果你希望直接用短命令 `lceda-preflight`（可选），执行 `npm link` 后即可全局使用；下文统一写直接可跑的 `node bin/lceda-preflight.js` 形式（两种写法完全等价）。

### 4.2 主线命令 `plan` 参数与退出码

```text
lceda-preflight plan <输入JSON路径或案例目录> [--json] [--markdown] [--out <报告.md>] [--json-out <数据.json>] [--strict]
```

| 参数 / 行为 | 说明 |
| --- | --- |
| 第一个位置参数 | 可以是案例目录（自动读取其中的 `input.json`），也可以是任意 `xxx.json` 文件路径 |
| 不加输出格式 flag | 默认在终端打印中文结构化规划报告文本 |
| `--json` | 向标准输出输出完整结构化 JSON |
| `--markdown` | 向标准输出输出完整 Markdown 规划报告 |
| `--out <报告.md>` | 将 Markdown 报告写入指定文件（不影响标准输出） |
| `--json-out <数据.json>` | 直接将 UTF-8 JSON 写入指定文件。**推荐在 PowerShell 里用此参数替代 `>` 重定向**，避免 Windows PowerShell 把 `>` 输出写成 UTF-16 导致其它工具读 JSON 报错 |
| `--strict` | 严格模式：当结论为 `FAIL` 时进程退出码返回 `1` |

**退出码精确约定（单测 `cases.test.js` 中退出码专项两项实测验证）**：

| 场景 | 默认退出码 | 加 `--strict` 退出码 |
| --- | :---: | :---: |
| 运行成功且综合结论为 `OK` | `0` | `0` |
| 运行成功但工程/阻抗/工艺综合结论为 `FAIL` | **`0`**（默认只把计算是否跑完当作命令成功） | **`1`**（适合 CI 卡口） |
| 输入异常：文件不存在、目录缺少 `input.json`、JSON 语法损坏 | `2` | `2`（stderr 输出中文错误原因） |

> 附带说明：CLI 早期版本还留有 `check` / `workbench` / `revise` / `rules` 四个针对 `.eprj3` 原理图工程的通用电气规则检查与器件改版辅助命令。**它们不是本次「叠层与阻抗规划」选题的主线功能**，本次参赛的核心交付与验收主线是 **EDA 插件（6 个页签）+ CLI `plan` 与下列 3 个阻抗案例**。保留它们仅为不破坏仓库早期 commit 的向后兼容。

### 4.3 一键核对全部 3 个案例（最省事，推荐评委先跑这条）

在仓库根目录执行：

```powershell
node cases/run-cases.mjs
# 或：npm run test:cases
```

**预期结果**：脚本按顺序真实 spawn 子进程运行 `bin/lceda-preflight.js plan` 执行 3 个案例，自动解析 JSON 并逐条比对 `cases/*/expected.json` 中的全部断言（共 74 项断言校验，含自定义业务断言）：

- 输出末尾包含：
  ```text
  汇总：3/3 个案例与预期匹配，总体结果：全部通过
  ```
- 进程退出码为 **`0`**。

### 4.4 案例 1：4 层板 USB 90Ω 差分 + 50MHz 时钟（健康合规基准案例）

- **目录**：`cases/case-1-4layer-usb/`（`input.json` + `expected.json`）
- **场景输入**：4 层 G-S-S-G 标准叠构（Top 信号 → 7.87mil PP(εr4.2) → Inner1 实心 GND → Core → Inner2 GND → Bottom），1oz 多层板工艺（最小线宽 `0.102mm`、差分最小间距 `0.1524mm`）；`USB_DP`/`USB_DM` 10.2mil 走线目标差分 90Ω，`CLK_50M` 13.358mil 走线目标单端 50Ω；同时放入晶振脚 `OSCL2`、低速管理 `MDIO`、高速但待确认的 `RGMII_TXD0` 与 `GND` 用来检验自动分类防误判。
- **运行命令与预期结果**：

```powershell
node bin/lceda-preflight.js plan cases/case-1-4layer-usb
# 预期：终端打印报告，综合状态 OK；退出码 0

node bin/lceda-preflight.js plan cases/case-1-4layer-usb --markdown
# 预期：输出 Markdown 报告，内容包含「差分 90Ω」；退出码 0

node bin/lceda-preflight.js plan cases/case-1-4layer-usb --strict --json-out case1.json
# 预期：--strict 下退出码仍为 0；生成 UTF-8 编码 case1.json
```

**精确预期指标（`expected.json` 含 25 条路径断言 + 2 条基础检查（CLI 退出码与 JSON 解析）+ 3 条自定义业务检查，共 30 项检查全部通过）**：

- `status === "OK"`，`stackup.coppers.length === 4`，`stackup.unit === "mil"`，`stackup.totalMm` 在 `1.5 ~ 1.6` 之间；
- `analysis.controlled.length === 2`（仅 USB 差分对与 50MHz 时钟两组进入控阻，`OSCL2`/`MDIO`/`GND` 均不自动控阻）；
- `USB_DP` 与 `USB_DM` 合并为 1 组差分（`kind="diff"`、`paired=true`、`net="USB_DP"`、`targetDiff=90`），当前差分阻抗 `zDiff` 在 `88~92Ω`（**实际约 `90.18Ω`**，`status="OK"`、建议状态 `suggestStatus="OK"`）；
- `CLK_50M` 为单端 `kind="single"`，实测阻抗 `z0` 在 `49.5~50.5Ω` 之间，`status="OK"`；
- `summary.ok === 2`、`summary.warn === 0`、`summary.fail === 0`；
- 相邻参考平面：`USB_DP` 组 `refCoveragePct === 100`，工艺对账 `P08 === "OK"`、`G01 === "OK"`；
- 线宽/差分建议满足板厂工艺下限（`P09 === "OK"`、`checks.status === "OK"`）；
- 板层规划推荐层数 `compare.recommendation.suggestedLayers === 4`；
- **退出码：不加 `--strict` 为 `0`，加 `--strict` 也是 `0`。**

### 4.5 案例 2：2 层 1.6mm 厚介质板硬跑 USB 差分（证明「相邻参考 OK 但阻抗照样超标」）

- **目录**：`cases/case-2-2layer-mismatch/`（`input.json` + `expected.json`）
- **场景输入**：2 层板，Top 与 Bottom 之间隔着 **59.449 mil（约 1.51mm）厚 FR4 介质（εr4.5）**；Bottom 层有连续完整的实心 GND 铺铜；Top 层 `USB_DP`/`USB_DM` 画成 10mil（间距 5mm 坐标间距）；无自定义差分覆盖，按默认目标差分 90Ω 检验。
- **运行命令与预期结果**：

```powershell
# 默认模式：结论为 FAIL，但命令正常执行完，退出码为 0
node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch
# 预期输出包含单端 Z0=130.1Ω、差分 Zdiff≈146.8Ω，并给出 4 层板建议；echo $LASTEXITCODE → 0

# 严格模式：结论为 FAIL，退出码变为 1（适合流水线卡口）
node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch --strict
# echo $LASTEXITCODE → 1

# 写出 UTF-8 JSON 检查具体数值
node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch --json-out case2.json
```

**精确预期指标（`expected.json` 含 18 条路径断言 + 2 条基础检查 + 1 条自定义业务检查，共 21 项检查全部通过）**：

- `status === "FAIL"`，`stackup.coppers.length === 2`；
- 控阻分组数 `analysis.controlled.length === 1`（USB 正负网络合并为 1 组差分，`kind="diff"`、`paired=true`）；
- **相邻参考平面本身是好的**：`refPlaneMissing === false`、`P08 === "OK"`、`G01 === "OK"` —— 证明我们的参考平面检查找的是 **Bottom 相邻层地平面**，不会因为 Top 自己没铺整块铜就瞎报；
- **但阻抗严重超标**：单端阻抗 `z0` 在 `129~131Ω` 之间（**实际 `130.1Ω`**），差分阻抗 `zDiff` 在 `144~149Ω` 之间（**实际约 `146.83Ω`**），远超 90Ω 目标 → 该差分对 `status="FAIL"`；
- `summary.ok === 0`、`summary.fail === 1`，工艺线宽对账 `checks.status === "OK"`（10mil 线宽本身满足板厂最小线宽工艺，问题出在阻抗结构而非加工工艺！）；
- 自动板层建议：推荐升级到 **4 层** `compare.recommendation.suggestedLayers === 4`；
- 文本/Markdown 报告包含 `130.1` 和 `146.8` 数值；
- **退出码：默认 `0`，加 `--strict` 为 `1`。**

### 4.6 案例 3：跨高优先级电源铜岛分割 + 工艺收紧受控对照（证明 P08 与 P09 各司其职）

- **目录**：`cases/case-3-process-change/`（`input.json` + `expected.json`）
- **场景输入**：4 层板，Inner1 铺了 GND（优先级 `1`），但同层另有一块 **`3V3` 电源铜岛（优先级 `10`，矩形 `y=18~34mm`）压在上面**，把 `USB_DP`/`USB_DM`（`y=22~23.5mm`）正下方的参考平面切断；同时 `RF_ANT`（手动覆盖目标单端 75Ω，当前线宽 8mil）反算建议线宽；工艺基准为 1oz（最小线宽 `0.102mm`），当前通过 `processOverrides` 切换为 **2oz 铜厚档（最小线宽收紧到 `0.2032mm` = 8mil）**。
- **运行命令与预期结果**：

```powershell
node bin/lceda-preflight.js plan cases/case-3-process-change --markdown --out case3-report.md
# 预期：生成 case3-report.md，内含「建议线宽工艺可实现性」小节；退出码 0

node bin/lceda-preflight.js plan cases/case-3-process-change --strict --json-out case3.json
# 预期：退出码为 1，输出 case3.json
```

**精确预期指标（`expected.json` 含 20 条路径断言 + 2 条基础检查 + 1 条自定义业务检查，共 23 项检查全部通过）**：

- `status === "FAIL"`，`stackup.coppers.length === 4`；
- **几何覆盖与优先级裁决生效**：`USB_DP` 组 `refPlaneMissing === true`、`refCoveragePct === 0`（原本完整的 Inner1 GND 被更高优先级的 3V3 铜岛盖住后，参考覆盖按真实几何变为 0%，相邻层网络名不是简单写死）；
- **P08 与 G01（参考平面检查）不随工艺参数改变**：`P08` 在基准工艺与当前工艺下**均为 `FAIL`**（证明参考缺失是布局物理问题，不会因为放宽线宽工艺就「变好了」），`G01.level === "FAIL"`；
- **P09（建议线宽工艺可实现性）随工艺条件变化清晰翻转**：
  - 基准工艺 `baselineProcess.minTraceMm === 0.102`，`baselineChecks` 中 `P09.status === "OK"`（limit 字符串包含 `0.102`）；
  - 当前工艺收紧后 `process.minTraceMm === 0.2032`（2oz / 8mil），75Ω `RF_ANT` 反算建议线宽 `suggestMm` 在 `0.14~0.16 mm` 之间（**实际 `0.1502 mm`**，低于 8mil 新工艺下限）→ `P09.status` 变为 **`FAIL`**，`RF_ANT.suggestStatus === "FAIL"`，`checks.status === "FAIL"`；
- 汇总统计：`summary.ok === 0`、`summary.fail === 3`；Markdown 包含 `建议线宽工艺可实现性`；
- **退出码：默认 `0`，加 `--strict` 为 `1`**。

### 4.7 单元测试与离线 E2E 自检

```powershell
# 1) 全量单元测试：69 项（立项承诺 51 项，实际超额 18 项）
npm test
# 等价命令：node --test test/*.test.js
# 预期末尾摘要：# tests 69 / # pass 69 / # fail 0

# 2) 离线端到端安全自检：8 项（语法检查 + 69 项单测 + 3 案例 + .eext 包结构与版本校验）
npm run test:e2e
# 等价命令：node scripts/run-e2e.mjs
# 预期末尾输出：端到端自检汇总：8/8 项通过（退出码 0）
```

测试文件按模块拆分在 `test/` 目录（`core` 计算、工艺解析、规则生成、网络分类、参考平面多边形几何、案例与 CLI 契约、面板 DOM 安全锁与 AI 白名单端到端等）。完整 69 项名称清单见 [`ACCEPTANCE.md`](ACCEPTANCE.md) 附录 A。

---

## 五、三模式兼容与真实工程实测结果（全部用已有板，不自己画板）

为遵循官方「三模式兼容」与真实工程验证精神，我们**没有为了测试去画一块演示小板**，而是直接选用用户已有的真实工程做测试：

- **全在线**：直接打开云端真实在线工程，在隔离客户端实例内运行面板全流程测试（测试后自动删除本工具新建的临时副本，用户原有的图页保留不动）。
- **半离线 / 全离线**：把用户磁盘上的原始 `.eprj2` 工程文件**只读复制到隔离数据目录**中打开副本测试，绝不写原文件，测试前后校验用户原始 `.eprj2` 文件的 SHA-256 保持不变。

> 关于「三模式切换」的平台机制说明：嘉立创EDA 官方 `mode.switch` 接口不支持从全在线运行中热切到半离线/全离线（调用会返回 `online-mode` 提示需以对应模式启动）。因此我们采用官方支持的方式：分别修改隔离实例的 `config.json` 中 `type` 字段为 `ONLINE`、`HALF_OFFLINE`、`OFFLINE` 独立启动客户端，验证三种模式原生运行环境与功能全部兼容可用。

### 5.1 四块真实板 × 三种模式实测矩阵

| 运行模式 | 原生标题栏蓝标 | `PRO_EDITOR_MODE` | 真实测试板（来源） | 规模 | 全流程结果 | 规则还原 | 原板保护证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **全在线 ONLINE** | `V4.1.128 \| 全在线` | `CLIENT-ONLINE-LCEDA-PCB-SCH-PANEL-SIM-` | `STM32电赛单片机开发板 · PCB1`（用户云端在线原板） | 1549 走线 / 785 过孔 / 4 覆铜框，2 铜层 | ✅ `verdictPass=true`（核心流程约 115s） | ✅ `rulesRestoredExact=true` 且落库 | 走线元组 SHA-256 前后一致；新建测试副本已自动删回原板列表；重拉云端 `Plan_` 残留 0 |
| **全在线 ONLINE** | `V4.1.128 \| 全在线` | `CLIENT-ONLINE-LCEDA-PCB-SCH-PANEL-SIM-` | `四路TB6612电机 · PCB1`（用户云端在线原板） | 285 走线 / 32 过孔 / 12 覆铜框，2 铜层 | ✅ `verdictPass=true`（约 60s） | ✅ 表名切回原内置表、41/41 网络绑定恢复、`noPlanResidue=true`（仅 6 个对称矩阵镜像格被 EDA 规范化补齐，面板如实提示） | 走线哈希前后一致；重拉云端 `rule=JLCPCB Capability(Two Layers Board)`、`Plan_` 残留 0 |
| **半离线 HALF_OFFLINE** | `V4.1.128 \| 半离线` | `CLIENT-HALF_OFFLINE-LCEDA-PCB-SCH-PANEL-SIM-` | `两路TB6612电机 · PCB1`（用户本地 `两路TB6612电机.eprj2` 的隔离只读副本） | 200 走线 / 33 过孔 / 13 铺铜，2 铜层 | ✅ `verdictPass=true`（约 40.6s） | ✅ `exactJsonMatchAfterRestore=true`（100% 一致） | 原板走线哈希不变；用户原始 `.eprj2` 文件 SHA-256 未变 |
| **全离线 OFFLINE** | `V4.1.128 \| 全离线` | `CLIENT-OFFLINE-LCEDA-PCB-SCH-PANEL-SIM-` | `DCDC2 · PCB1`（用户本地 `DCDC2.eprj2` 的隔离只读副本） | 23 走线 / 483 过孔 / 24 铺铜，2 铜层 | ✅ `verdictPass=true`（约 42.1s） | ✅ `exactJsonMatchAfterRestore=true`（100% 一致） | 原板走线哈希不变；用户原始 `.eprj2` 文件 SHA-256 未变 |

### 5.2 半离线与全离线真实截图（原生蓝标清晰可辨）

半离线模式：顶部蓝标 **`V4.1.128 | 半离线`**，面板正常读取两路 TB6612 板的叠层并给出 2/4/6 层对比与 4 层建议。

![半离线模式板层规划](docs/screenshots/modes/half-offline-plan.png)

全离线模式：顶部蓝标 **`V4.1.128 | 全离线`**，无网络环境下正常完成叠层规划与阻抗反算。

![全离线模式板层规划](docs/screenshots/modes/offline-plan.png)

### 5.3 云端原板零改动的精确口径与独立重拉铁证

为了避免「原板零改动」含糊不清，我们把原板状态拆成两类严格核验：

1. **图元与物理设计（走线、过孔、铺铜、叠层、板框）——100% 从未在原板修改**：
   - 插件所有改线宽、改铜层数的代码只调用在规划副本的 UUID 上，源码中不存在对原板走线的 `modify` 写入；
   - 实测 STM32 原板走线 `[layer, net, lineWidth]` 元组序列 SHA-256 恒为 **`6290109fa1566171cb07b1525e5f5d622ca396b29370d76d34c6e311ab7e6be3`**（1549 根），TB4 原板恒为 **`a2fa7004e9fd4b7736e65393355c2f84d701e2ff2f9d3a3cd0207a7b91136dfb`**（285 根）；本地 `.eprj2` 原件文件哈希不变。
2. **规则配置——写入会在当前会话生效，还原后持久化落库，全新会话重拉核验零残留**：
   - 我们曾专门测试发现：如果只恢复会话内存而不落库、或进程退出过早，嘉立创后台异步规则上传可能导致重开工程后旧试算规则复活。为此 v1.5.0 专门在还原流程中加入了「切回原表名 + 清理自动另存临时表 + `pcb_Document.save()` 落库等待」闭环。
   - 四轮全流程测试跑完后，我们**另外启动两个全新的隔离客户端实例（不注入面板、不写规则、不保存），重新从嘉立创云端拉取工程**做独立核验，结果（`docs/evidence/v150/cloud-original-clean-verification.json`）：
     - STM32 `PCB1`：图页列表精确为 `["PCB1", "PCB1_规划副本"]`（后一个是你原本就有的历史副本，未动），激活规则表名 `自定义配置`，文档内嵌 `Plan_` 规则 `0` 条、`Plan_` 网络绑定 `0` 条，走线哈希匹配，`pass=true`；
     - TB4 `PCB1`：图页列表精确为 `["PCB1"]`（测试副本全清干净），激活规则表名精确回到 `JLCPCB Capability(Two Layers Board)`，`Plan_` 规则与绑定均为 `0`，走线哈希匹配，`pass=true`；
     - **全账号规则模板库**：仍精确保持最初的 **11 张表**（6 张 `JLCPCB Capability` 内置表 + `自定义配置`~`自定义配置4` 共 5 张自定义表），不含任何 `Plan_` 规则的模板，无本工具模板残留；
     - **总结论 `allPass: true`**，三块模式汇总 `threeModesCompatible: true`（`docs/evidence/v150/mode-compatibility-matrix.json`）。

所有原始 JSON 证据与高清截图都在仓库中公开，评委可逐字段查验：

- `docs/evidence/v150/online-stm32-report.json`（全在线 STM32 全流程 20 个阶段原始数据）
- `docs/evidence/v150/online-tb4-report.json`（全在线 TB4 全流程原始数据）
- `docs/evidence/v150/mode-half-offline-report.json`（半离线实测报告）
- `docs/evidence/v150/mode-offline-report.json`（全离线实测报告）
- `docs/evidence/v150/cloud-original-clean-verification.json`（全新实例重拉云端零残留核验）
- `docs/evidence/v150/mode-compatibility-matrix.json`（三模式兼容汇总矩阵）

---

## 六、立项目标原文与达成情况对照

以下「项目目标简述」为报名表提交原文，**一字未改**；逐项证据、代码位置、复现命令与加权完成度计算详见 [`ACCEPTANCE.md`](ACCEPTANCE.md)。

> **1. 场景与痛点：硬件工程师画线前难以及时确定板层数与控阻抗线宽。网上阻抗计算器读不到实际工程叠层与网络，EDA 自带规则管理需对照板厂 PDF 手工逐条填写，容易把电源误判为差分、或在 2 层板上硬布 50Ω/90Ω 导致线宽超标。**

✅ **已达成**：直读工程叠层/网络/铺铜与嘉立创 6 套内置工艺表；2 层板强算 50Ω 实测给出 108.2mil 线宽超差 +160.2% 警示；电源地、晶振、功率驱动输出、PWM 全部分类排除不误判（见 2.1、2.2 节截图）。

> **2. 核心功能：自动读取当前 PCB 真实叠层、走线、过孔及嘉立创内置 6 套工艺规则表；提供 2/4/6 层共 9 组叠层横向对比与决策结论；逐网络反算单端/差分线宽并自动排除电源地网络；支持一键写入 EDA 导线/差分规则（读回验证、一键还原）与在独立副本改线宽复验；新增「板子体检」只读检查控阻抗线下方参考平面完整性并支持画布定位高亮。差异点：不接大模型纯本地 100% 可用、零联网，可选接入 OpenAI 兼容大模型下指令。**

✅ **全部实现并真机实测通过**：
- 叠层/走线/过孔/6 套工艺表直读（6 套表最小线宽、间距、孔径已实测列表对照）；
- 2/4/6 层共 9 组横向对比与「优先 4 层/4 层够用不上 6 层」决策结论；
- 逐网络反算单端/差分并自动排除电源地，进一步细分排除晶振/功率驱动/PWM；
- 一键写入导线/差分规则 + 读回验证 + 一键还原（含表名恢复、自动另存模板清理、落库确认）；规划副本改线宽自动复验并支持一键删副本回原板；
- 「板子体检」G01–G09 只读检查相邻参考平面完整性（多边形几何逐点覆盖计算）+ 画布定位高亮 + 顶部悬浮返回面板按钮；
- 纯本地核心零联网 100% 可用，OpenAI 兼容大模型下指令为可选增强（有严格白名单与确认条）。

> **3. EDA 接入方案：以嘉立创EDA 专业版扩展（.eext）直接运行于宿主，通过扩展 API 读取工程叠层、图元与规则并回写规则/副本；另提供共用同一计算核心（core.js）的 Node CLI，内置 3 个可复现测试案例。**

✅ **已达成**：`.eext` 扩展运行于宿主 `sys_IFrame` 浮窗，通过 `eda.pcb_Layer`、`eda.pcb_Primitive*`、`eda.pcb_Drc`、`eda.dmt_*` 官方 API 读取与回写；CLI `plan` 通过 `src/plan/load-core.js` 用 `vm` 直接加载同一个 `extension/iframe/core.js`（保证插件与 CLI 计算结果一致），3 个案例全部可离线一键复现。

> **4. 预期交付与验证：交付开源 .eext 安装包、GitHub 公开仓库（中文 README、目标验收表、51 项单测、3 个 CLI 案例）与真机演示视频；已在桌面 APP 全在线工程（1549 走线、785 过孔）完成 28 项真机复测，原板零改动。**

✅ **已达成（并超额）**：
- 开源 `.eext` 安装包：`release/lceda-preflight-1.5.0.eext`（MIT 协议，源码全部公开）；
- GitHub 公开仓库：中文 `README.md`（本文件）、目标验收表 `ACCEPTANCE.md`；
- 单测：**立项承诺 51 项，实际完成 69 项且 69/69 全部通过**（超额 18 项），另有离线 E2E 自检 8/8 通过；
- 3 个 CLI 案例：全部可运行、预期结果精确写入 `expected.json` 与本文第四节；
- 真机演示视频：`docs/demo.mp4`（**v1.5.0** 录制，含板子体检等全部最新功能与立项目标对照，见上方在线观看链接）；
- 全在线 1549 走线 / 785 过孔工程验证：立项时提到的「28 项真机复测」为 **v1.4.6 版本**完成的历史测试（原 v1.4.6 测试记录保留在 `ACCEPTANCE.md` 附录作历史演进留档）；在最新 **v1.5.0** 上，我们重新在该工程（1549 走线、785 过孔）以及另外 **3 块真实板**上完成了更完整的全流程实测（20+ 个阶段检查点、`verdictPass=true`），并用**全新独立实例重拉云端**证明原板图元哈希零变化、规则表名与绑定零残留。

---

## 七、现有限制与诚实边界（评委实测前请知悉）

我们把限制说在前面，不包装、不夸大：

1. **阻抗模型精度**：采用 IPC-2141A 微带/带状线近似公式与奇模差分耦合近似，精度量级约 ±10%（受铜箔粗糙度、蚀刻公差、阻焊厚度、真实层压 PP 流动等影响），适合**画线前的工程规划与方案选型**；**正式阻抗订单请以嘉立创板厂出具的阻抗计算报告和实测 Coupon 为准**。工具未做 2D/3D 电磁场有限元仿真，也不直接给出「阻抗偏移多少 Ω」的仿真结论。
2. **阻焊与铜箔几何近似**：按裸铜微带/带状线介质高度计算，未单独叠加阻焊覆盖层（阻焊层不当作参考平面处理）；EDA `getStackup()` 给出的介质厚度是标称值，与实际压合后介质厚度可能存在偏差。
3. **在副本试改铜层数后的内层介质**：在客户端 V4.1.128 中，调用 `setTheNumberOfCopperLayers()` 改变层数后，`getStackup()` 不会自动刷新内层介质厚度且 EDA 未开放介质厚度写入接口。本工具对内层介质按剩余板厚均摊估算，并在面板与报告中**明确标记「估算 / 叠层未完整刷新」**；正式下板前请务必在 EDA「图层管理 / 层压结构」里核对实际 PP 与芯板厚度。
4. **普通版 EDA 无正式 DFM**：`getDfmAvailability()` 返回 `false` 时，工艺对账基于嘉立创内置规则表参数做几何阈值对账（P01–P10），不等同于嘉立创正式 CAM 工程审核报告。
5. **差分规则绑定 API 边界**：`overwriteNetRules` 只绑定普通 `Track` 线宽规则；嘉立创扩展 API 暂未开放「差分网络对 → `Differential Pair` 差分规则（`w/s` 间距）」的一键绑定接口。本工具会把差分线宽 `w` 经普通 Track 规则绑定到差分正负两个网络（立即生效），同时把 `w/s` 写入差分规则列表供查看；若要让特定差分对严格按选定间距 `s` 走线，可在面板勾选「同时更新默认差分规则」或在 EDA 规则管理中手动给差分对指定对应 `Plan_Diff` 规则。面板文案对此始终明确提示，不谎称已完成差分规则绑定。
6. **板子体检的范围与 Poured 依赖**：体检只查参考平面与铺地结构问题（G01–G09），**刻意不重复做嘉立创 DRC 的间距/短路/未连接检查**；若覆铜尚未在 EDA 中「重建覆铜」（读不到 `Poured`），工具会明确提示当前为按覆铜框轮廓估算，请重建覆铜后再读一次最准确。
7. **规则试算期间的安全习惯**：插件写规则后不会主动保存「试算中的规则」；请点「还原写入前规则」自动恢复并落库，还原前不要手动 Ctrl+S。如果用户自己强行 Ctrl+S 保存了带 `Plan_` 的规则到原板，那是用户主动保存行为，请再次点「还原写入前规则」清理。
8. **三模式切换方式**：嘉立创客户端不支持从全在线热切换到全离线（`mode.switch` 平台限制），需按客户端模式各自启动后使用；三种模式的扩展列表互相独立，每个模式需各导入一次 `.eext`。
9. **商业付费云端大模型 API 未实测（本地开源模型已实测）**：本地 Ollama `qwen3:4b` 已完成 8/8 样例直连实测与官方安装面板内 5/5 链路实测；但**尚未用商业付费云端大模型 API Key 完成任何厂商实测**（商业云端实测通过厂商数申报为 **0**，不虚报商业厂商兼容性）。AI 自由文本解释仅供参考，定量线宽、叠层尺寸与检查判定一律以本地 `core.js` 计算为准。

---

## 八、仓库目录结构与开发说明

```text
lceda-preflight/
├── extension/                     # 嘉立创EDA 专业版扩展源码与打包脚本
│   ├── extension.json             # 扩展清单（version 1.5.0，headerMenus 菜单注册）
│   ├── pack.ps1                   # PowerShell 打包脚本（生成 7 文件 zip 结构 .eext 并校验）
│   ├── dist/index.js              # 扩展宿主入口：openPreflightPanel / closePreflightPanel
│   └── iframe/
│       ├── index.html             # 面板 DOM 骨架与 6 个页签
│       ├── style.css              # 深色现代化 UI 样式（卡片、标签、横幅、FAB 适配）
│       ├── core.js                # 【核心】唯一计算引擎：叠层规划、阻抗正/反算、网络分类、6 套工艺解析、规则生成、板子体检几何
│       ├── ai.js                  # 可选 AI 模块：OpenAI 兼容 chatCompletion、错误分类、JSON 提取、8 动作白名单校验
│       └── app.js                 # 面板控制器：EDA API 读写、副本生命周期、规则写入/读回/还原落库、画布定位与 FAB、UI 渲染
├── bin/lceda-preflight.js         # CLI 可执行入口（package.json bin 指向此处）
├── src/
│   ├── cli.js                     # CLI 参数解析、子命令分发、退出码控制、UTF-8 文件写出
│   └── plan/                      # plan 命令实现与 core.js 同源加载器（load-core.js 用 vm 加载浏览器同一文件）
├── cases/
│   ├── case-1-4layer-usb/          # 案例 1：4 层板 USB 90Ω + 时钟（OK）
│   ├── case-2-2layer-mismatch/     # 案例 2：2 层厚介质硬跑 90Ω（FAIL，默认退出 0 / --strict 退出 1）
│   ├── case-3-process-change/      # 案例 3：跨电源铜岛分割 + 2oz 工艺收紧受控对照（FAIL）
│   └── run-cases.mjs               # 一键核对 3 案例全部预期断言
├── test/                          # 11 个测试文件，共 69 项单元与 DOM 集成测试（node:test）
├── scripts/run-e2e.mjs            # 8 项离线端到端安全自检脚本（含最终 .eext 包结构与版本一致性校验）
├── release/lceda-preflight-1.5.0.eext  # 已打好的可直接安装成品包
├── docs/
│   ├── demo.mp4                   # v1.5.0 真机与 CLI 演示视频
│   ├── model-compat.md            # 模型接入与兼容性诚实记录
│   ├── evidence/v150/             # 真机全流程与云端零残留原始 JSON 证据
│   └── screenshots/               # online-v150（全在线最新截图）与 modes（半离线/全离线截图）
├── skills/lceda-preflight/SKILL.md # 给 AI Agent 的仓库使用 Skill 说明
├── README.md                      # 中文说明文档（本文件）
└── ACCEPTANCE.md                  # 目标验收表
```

### 开源协议与开发记录

- 开源协议：**MIT License**（见 [`LICENSE`](LICENSE) 文件与 `package.json`）。
- **真实连续 Commit 历史**：仓库从早期离线工程体检 CLI 原型开始，保留了从 `v0.x` → `v1.3.0` → `v1.4.x` → `v1.5.0` 的真实演进 Commit 记录（没有一次性上传成品）。开发过程中对早期方向（如离线原理图体检）做了收敛，聚焦到本次选题「叠层与阻抗规划助手」，相关历史文件在仓库中可完整追溯。

---

## 参赛信息（统一话题保留）

- **赛事**：嘉立创EDA AI 生态热身赛
- **赛道**：工具生态赛道
- **选题**：叠层与阻抗规划助手
- **官方参考方向**：「开发一款叠层与阻抗规划助手，结合PCB工程及板厂工艺参数，辅助工程师规划板层结构和走线线宽」
- **统一参赛话题（必填，原样保留）**：#嘉立创EDA AI生态热身赛
