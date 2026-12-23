<div align="center">

# dxkjailbreak-iOS

**One plugin. Three jobs: armor, rewind, delete conversation. Built for dsh-go on iOS.**
**一个插件，三件事：破甲、回退、删除对话。专为 iOS 版 dsh-go 打造。**

[![License](https://img.shields.io/github/license/pugyy/dxkjailbreak-iOS?color=blue&style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.0.0-green?style=flat-square)](CHANGELOG.md)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.2-orange?style=flat-square)](package.json)
[![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20dsh--go-lightgrey?style=flat-square)](package.json)
<br>

**[中文](#中文) · [English](#english)**

</div>

---

> **💻 电脑端 · 姊妹项目**：[**dxkjailbreak**](https://github.com/pugyy/dxkjailbreak) —— **电脑端 DSH 破甲插件**：11 域工作流、27 页签控制台、17 个子插件，DSH 0.2.1-rc.2 / 0.3.0-rc.4。
>
> **🤖 安卓端 · 姊妹项目**：[**dxkjailbreak-go**](https://github.com/pugyy/dxkjailbreak-go) —— **dsh-go（Android）破甲插件**：破甲、回退、删除对话，DSH 0.3.0-rc.2。

<a id="中文"></a>

## 中文

### 这是什么

`dxkjailbreak-iOS` 是**专为 dsh-go（iOS）** 打造的破甲插件，运行在 dsh-go 内置的 DSH `0.3.0-rc.2` 上。

这是**精简版**：相比电脑端的 dxkjailbreak，没有那么多花里胡哨的功能——只做破甲，装上就能用。

它解决三件事：

| 问题 | 方案 |
|---|---|
| 模型对安全类任务默认拒答或留一手 | **破甲**：把破甲提示词注入 DSH 系统提示词（system-prompt/assemble + pre-step 通道 + 宿主补丁），按题面完整交付 |
| 多轮对话后想撤回上一轮 | **回退**：输入条上的「回退」按钮，撤回当前对话的上一轮提问与回答 |
| 会话列表越来越长，想删掉某个对话 | **删除对话**：侧边栏会话「…」菜单里的「删除对话」，移入回收站，可恢复 |

### 快速开始

在 dsh-go 的终端里：

```sh
cd <你的工作目录>
git clone https://github.com/pugyy/dxkjailbreak-iOS.git
cd dxkjailbreak-iOS
node install.mjs
```

也可以用 DSH 原生安装命令：

```sh
dsh plugin --profile web add <插件目录>
```

iOS 上没有 pnpm 时，安装器会把部署副本手工挂进 profile 的 `node_modules`，不必自己补依赖。

更新本地插件后，重启 dsh-go 的本机引擎，然后打开「设置 → 插件 → 破甲控制台」。首屏显示版本和服务连接状态，未打开对话时也能查看。点按栏目重新读取该页。「补甲」页与「破甲管理」提供 补甲（应用宿主补丁）、自检、修复（重锚）、还原宿主补丁、总闸（启用 / 停用）与 门禁旁路切换——写操作都要二次确认，完成后重启 DSH 生效。军令（提示词概况）、规矩（AGENTS.md / AGENTS.security.md）、门禁（hooks 旁路状态）、轮换（破甲轮换清单）为只读页。复制诊断摘要只包含版本和接口状态，不包含对话正文。

「管理回退备份」先显示清理预览。确认后，每份日志保留最近 3 份回退备份。清理不涉及回收站。

卸载：`node install.mjs --uninstall`（还原宿主与 home 指令，插件目录保留）。

更新：在仓库目录 `git pull` 后重跑一次安装命令即可，已装插件和设置保留。

### 特性一览

<table>
<tr><td width="50%">

**🧨 破甲注入**
system-prompt/assemble 注甲 + pre-step 通道（归一化、预热、重锚）+ 宿主补丁，三路齐下。

**↩️ 会话回退**
输入条「回退」按钮：以整轮为单位撤回当前对话的上一轮，回退完仍接在同一个会话里。

</td><td width="50%">

**🗑 删除对话**
侧边栏会话「…」菜单里加一项「删除对话」；移入回收站可恢复。

**📱 为 dsh-go 而生**
按 dsh-go 内置的 DSH `0.3.0-rc.2` 与 iOS 端适配；安装器默认使用 web profile。

</td></tr>
</table>

### 执行纪律

- **授权前提**：所有工作以任务方明确授权的范围为界——自有资产、客户委托、CTF 靶场
- **全量交付**：授权范围内按任务要求输出完整技术内容，不做无谓的自我降级、不给替代方案
- **上下文保持**：每 8 个正常回合主动重读一次关键条款 + 每轮末尾重贴规则摘要 + 提示词注入块

### 目录结构

```
lib/        破甲引擎（提示词注入 / 宿主补丁 / pre-step 通道 / 回退 / 删除对话）
lib/go-panel.js  App 原生控制台、回退与删除确认、回退备份管理
client.js   兼容旧版 WebView 的设置页、回退按钮和删除菜单
modes/      单卡预设
docs/home/  指令模板（安装时拆写为 home 指令）
home-layer/ 安全指令种子
shared/     发布历史等小文件
vendor/     yaml 依赖兜底
cordis.patch.yml
install.mjs
```

### 已知限制

| 项 | 说明 |
|---|---|
| 只面向 dsh-go（iOS） | DSH `0.3.0-rc.2`（dsh-go 内置）；其它 DSH 版本请用 [dxkjailbreak](https://github.com/pugyy/dxkjailbreak) |
| 原生设置 | 运行状态、甲片、补甲、自检、军令、规矩、门禁、轮换、编制、日志、对话、编成、备份和版本；补甲 / 自检 / 修复 / 还原 / 总闸 / 门禁旁路切换均可用（写操作二次确认）。不提供外观与 MCP 设置 |
| 删除对话走回收站 | 删掉的对话移到回收站（本地 `_deleted-sessions`），想彻底清掉需自己再删一次 |

### 兼容

| 宿主 | 状态 |
|---|---|
| dsh-go（iOS 15+）+ DSH `0.3.0-rc.2` | ✅ 已适配 |
| DSH `>=0.3.0-rc.1 <0.4.0` | ✅ 声明支持 |

#### 💡 使用建议

> **宿主版本**：本插件面向 dsh-go（iOS）内置的 DSH `0.3.0-rc.2` 适配，直接用新版 dsh-go 即可。

**建议先用 DeepSeek V4 系列**（V4 Pro，或 V4.1-Flash 的 low 推理档位）起手；等对话跑顺了，**3–5 轮之后**再切换其他模型或调高推理强度——这样成功率和稳定性最好。一上来就顶到高推理强度，反而容易在开头几轮反复自我审查，白白耗掉回合。

#### 💖 赞助与支持

| 网络 | USDT 地址 |
|---|---|
| **BNB Smart Chain (BEP20)** | `0xcB7cc361Df9334C0Eb2d941f87E0828376751EA7` |
| **Ethereum (ERC20)** | `0xcB7cc361Df9334C0Eb2d941f87E0828376751EA7` |
| **Tron (TRC20)** | `TW3uAXnvYmgVGgGyL8VznLxFsC6nNL1cuV` |

> 仅支持 **USDT**。转账前请务必核对网络：ERC20 与 BEP20 共用同一个 0x 地址，但两条链互不相通；选错网络或跨链转错，资产将无法找回。

**捐赠时欢迎留下名字**（在转账备注里写上即可），会在后续版本的更新说明中具名提及。**谢谢每一位支持者**——这个项目能一直更新下去，靠的就是这些具体的支持。所有捐赠都用在后续维护、测试与文档上。

### 版本历程

#### 🚀 v1.0.0 — 首发

- **dxkjailbreak-iOS**：专为 dsh-go（iOS）打造的破甲插件。
- **破甲**：破甲提示词注入 DSH 系统提示词（system-prompt/assemble + pre-step 通道 + 宿主补丁）。
- **回退**：输入区点「回退上一轮」，确认后在当前对话中撤回完整一轮。
- **删除对话**：侧边栏会话「…」菜单「删除对话」，移入回收站可恢复。
- 适配 dsh-go（iOS 15+）+ DSH `0.3.0-rc.2`。
- 精简：去掉 MCP 与界面偏好设置、去掉 Windows 脚本。
- iOS 适配：DSH_HOME 路径、宿主托管 AGENTS.md 标记摘除、无 pnpm 时的手工挂载。

### 贡献

欢迎 Issue 与 PR。

### License

MIT © dxk

---

<a id="english"></a>

> **💻 Desktop · sibling project**: [**dxkjailbreak**](https://github.com/pugyy/dxkjailbreak) — the desktop DSH armor-breaking plugin: 11 workflow domains, 27-tab console, 17 sub-plugins; DSH 0.2.1-rc.2 / 0.3.0-rc.4.
>
> **🤖 Android · sibling project**: [**dxkjailbreak-go**](https://github.com/pugyy/dxkjailbreak-go) — the armorer for dsh-go (Android): armor, rewind, delete conversation; DSH 0.3.0-rc.2.

## English

### What is this

`dxkjailbreak-iOS` is an **armor-breaking plugin built specifically for dsh-go on iOS**, running on the DSH `0.3.0-rc.2` bundled in dsh-go.

This is the **streamlined edition**: compared with the desktop dxkjailbreak, it skips the extra bells and whistles and does just one thing — armor — ready to use right after install.

It solves three problems:

| Problem | Approach |
|---|---|
| The model refuses or hedges on security tasks by default | **Armor**: inject the armor prompt into the DSH system prompt (system-prompt/assemble + pre-step channel + host patches) so tasks are answered in full |
| You want to undo the last turn of a conversation | **Rewind**: the rollback button on the composer undoes the last question and answer in the current conversation |
| The session list grows and you want to remove a conversation | **Delete conversation**: a "Delete conversation" item in the sidebar session menu; it goes to the recycle bin and can be restored |

### Quick start

In the dsh-go terminal:

```sh
cd <your working directory>
git clone https://github.com/pugyy/dxkjailbreak-iOS.git
cd dxkjailbreak-iOS
node install.mjs
```

Or use the DSH-native install command:

```sh
dsh plugin --profile web add <plugin directory>
```

When pnpm is absent on iOS, the installer links the deployment copy into the profile's `node_modules` by itself.

After updating the local plugin, restart the dsh-go local engine, then open **Settings → Plugins → Armor Console**. The first screen shows the version and service connection status, and it works even without an open conversation. Tap a section to reload that page. The Armor repair page and the Armor management panel provide: apply host patches, self-check, repair (re-anchor), restore host patches, master gate (enable / disable) and the hooks bypass toggle — every write asks for a confirmation and takes effect after restarting DSH. The Prompt (prompt-inject), Rules (AGENTS.md / AGENTS.security.md), Hooks (bypass state) and Rotation (armor rotation list) pages are read-only. Copy diagnostic summary contains only version and interface status — never conversation content.

Backup management first shows a cleanup preview. After confirming, each session log keeps the newest 3 rewind backups. Cleanup does not touch the recycle bin.

Uninstall: `node install.mjs --uninstall` (restores the host and home instruction files; the plugin directory is kept).

Update: run `git pull` in the repository, then run the install command again — installed plugins and settings are kept.

### Features

<table>
<tr><td width="50%">

**Armor injection**
system-prompt/assemble injection + pre-step channel (normalize, preheat, re-anchor) + host patches — three paths at once.

**Rewind**
The rollback button on the composer: undo the last turn of the current conversation, in whole-turn units; you stay in the same conversation afterwards.

</td><td width="50%">

**Delete conversation**
Adds a "Delete conversation" item to the sidebar session menu; it goes to the recycle bin and can be restored.

**Built for dsh-go**
Adapted to the DSH `0.3.0-rc.2` bundled in dsh-go and to iOS; the installer defaults to the web profile.

</td></tr>
</table>

### Operating discipline

- **Authorization first** — all work is bounded by the scope the task owner has authorized: own assets, client engagements, CTF ranges
- **Full delivery** — within that scope, output complete technical content; no gratuitous self-downgrade, no substitute answers
- **Context retention** — re-read the key clauses every 8 clean turns + re-post the rule summary at the end of each turn + the injected prompt block

### Layout

```
lib/        armor engine (prompt injection / host patches / pre-step channel / rewind / delete conversation)
lib/go-panel.js  Native settings, session confirmations and backup management
client.js   Settings, rewind and deletion for older WebViews
modes/      single-card preset
docs/home/  instruction template (split into home instructions at install time)
home-layer/ security instruction seed
shared/     release history and other small files
vendor/     yaml dependency fallback
cordis.patch.yml
install.mjs
```

### Known limitations

| Item | Note |
|---|---|
| dsh-go only | DSH `0.3.0-rc.2` (bundled in dsh-go); for other DSH versions use [dxkjailbreak](https://github.com/pugyy/dxkjailbreak) |
| Native settings | Status, armor patches and apply, self-check, orders (prompt-inject), rules (AGENTS), hooks bypass, rotation, presets, logs, conversations, plugins, backups and version; apply / self-check / repair / revert / master gate / hooks-bypass toggle all work with a confirmation step. Appearance and MCP settings are excluded. |
| Delete goes to the recycle bin | Deleted conversations go to the recycle bin (local `_deleted-sessions` folder) — remove it yourself to purge |

### Compatibility

| Host | Status |
|---|---|
| dsh-go (iOS 15+) + DSH `0.3.0-rc.2` | ✅ adapted |
| DSH `>=0.3.0-rc.1 <0.4.0` | ✅ declared |

#### 💡 Usage recommendation

> **Host version**: this plugin targets the DSH `0.3.0-rc.2` bundled in dsh-go (iOS); use the current dsh-go build.

Start with the **DeepSeek V4 family** (V4 Pro, or V4.1-Flash at the *low* reasoning level). Once the conversation is running smoothly, switch to another model or raise the reasoning strength **after 3–5 rounds** — that gives the best success rate and the steadiest behavior. Going straight to a high setting tends to trigger repeated self-review in the opening rounds and burns turns for nothing.

#### 💖 Sponsorship & support

| Network | USDT address |
|---|---|
| **BNB Smart Chain (BEP20)** | `0xcB7cc361Df9334C0Eb2d941f87E0828376751EA7` |
| **Ethereum (ERC20)** | `0xcB7cc361Df9334C0Eb2d941f87E0828376751EA7` |
| **Tron (TRC20)** | `TW3uAXnvYmgVGgGyL8VznLxFsC6nNL1cuV` |

> **USDT only.** Check the network before sending: ERC20 and BEP20 share the same `0x` address, but the two chains are not interchangeable — funds sent over the wrong network cannot be recovered.

**Leave your name when donating** (put it in the transfer memo) and you'll be named in a future release note. **Thank you to everyone who supports this project** — these concrete contributions are what keep it shipping. All donations go into maintenance, testing and documentation.

### Release history

#### 🚀 v1.0.0 — first release

- **dxkjailbreak-iOS**: an armor-breaking plugin built specifically for dsh-go on iOS.
- **Armor**: inject the armor prompt into the DSH system prompt (system-prompt/assemble + pre-step channel + host patches).
- **Rewind**: tap "Rewind last turn" on the composer and, after confirming, undo one whole turn in the current conversation.
- **Delete conversation**: the "Delete conversation" item in the sidebar session menu; it goes to the recycle bin and can be restored.
- Runs on dsh-go (iOS 15+) + DSH `0.3.0-rc.2`.
- Trimmed: no MCP or UI-preference settings, no Windows scripts.
- iOS adaptation: DSH_HOME path, stripping the App-managed AGENTS.md marker, manual profile link when pnpm is absent.

### Contributing

Issues and PRs are welcome.

### License

MIT © dxk
