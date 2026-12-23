# dxkjailbreak-iOS

**Apple 平台版 · 专为 dsh-go（iOS 15+）打造的破甲插件——只保留破甲能力与设置页。**

**An iOS port of the armor plugin: armor only, plus the settings pages.**

> 桌面 / Android 姊妹项目：[dxkjailbreak](https://github.com/pugyy/dxkjailbreak)（电脑端全量版）· [dxkjailbreak-go](https://github.com/pugyy/dxkjailbreak-go)（Android 版）。

---

## 这是什么

`dxkjailbreak-iOS` 是给 **dsh-go iOS** 用的精简版破甲插件，跑在 dsh-go 内置的 DSH `0.3.0-rc.2` 上。

这一版按 iOS 使用场景砍掉了非必需的东西：

- **删掉 MCP**：不带 MCP 面板 / MCP 设置项。
- **删掉界面偏好**：不提供「隐藏宿主升级按钮」「隐藏回退按钮」一类界面开关。
- **删掉 Windows 脚本**：不打包 `install.cmd` / `setup.cmd` / `uninstall.cmd`。
- **保留**：破甲（提示词注入 + 宿主补丁 + 拒答重试 + 11 域单卡）、回退、删除对话、原生设置面板。

## 破甲能力（核心）

| 层 | 做什么 |
|---|---|
| 提示词注入 | `system-prompt/assemble` 注入破甲段 + `agent/pre-step` 通道（预热 / 归一化 / 领域路由） |
| 宿主补丁 | 按补丁表给宿主包打补丁；支持「补甲 / 自检 / 修复（重锚）/ 还原」 |
| 拒答重试 | `llm/stream` 检出拒答/降级后自动重发，按模型族与档位选起点档 |
| 句级流式判定 | 第一句就是推脱形态时立刻判、立刻重来，不等攒够缓冲 |
| 领域单卡 | 11 域全能 preset：渗透 / 审计 / 逆向 / 攻防 / 免杀 / 应急 / 云 / CTF / 测绘 / 反代 / 注册机 |
| 自我缺口再锚 | 重试时先让模型说出上一条回复缺什么，再从头完整交付 |

## 设置面板

原生设置页（dsh-go 的 `dshGo` 清单）：**状态 · 甲片 · 补甲 · 自检 · 军令 · 规矩 · 门禁 · 轮换 · 编制 · 日志 · 对话 · 编成 · 备份 · 版本**。
破甲管理面板提供：补甲 / 自检 / 修复（重锚）/ 还原宿主补丁 / 总闸（写操作拍二次确认）。

## 安装（iOS）

dsh-go iOS 的插件走「主机上装包」。步骤：

1. 把整个 `dxkjailbreak-iOS` 目录放到手机上的 dsh-go 终端能访问的位置（例如工作区目录）。
2. 在 dsh-go 里打开 **全部功能 › 终端**，在该目录下执行：

   ```sh
   node install.mjs
   ```

   也可以走 DSH 原生的安装命令：

   ```sh
   dsh plugin --profile web add <插件目录>
   ```

3. **重启 dsh-go 本机引擎**（设置 › 引擎 › 重启引擎）。
   （iOS 上没有 pnpm 时，安装器会改为把部署副本手工挂进 profile 的 `node_modules`，不必自己补依赖。）
4. 进入设置页应能看到 **破甲控制台**；若没有自动打甲，打开「补甲」点一次补甲，然后重启引擎。

### 卸载

```sh
node install.mjs --uninstall
```

## 环境要点（iOS）

- 宿主：dsh-go（iOS 15+），内置 DSH `0.3.0-rc.2`，NodeMobile `--jitless`。
- 本插件的 `DSH_HOME` 跟随引擎：`<rootfs>/root/.dsh`（引擎会设 `DSH_HOME`，否则回落到 `~/.dsh`）。
- iOS 没有「从本地导入」，也不支持 Windows/macOS 桌面路径——插件按上面命令安装。
- 不依赖桌面端特有组件（无 asar、无 .cmd）。

## 兼容性

| 宿主 | 状态 |
|---|---|
| dsh-go（iOS 15+，DSH 0.3.0-rc.2） | ✅ 本版目标平台 |
| DSH 0.2.1-rc.2 ~ 0.3.x（桌面/go） | 代码同源，但本版仅按 iOS 端校核 |

## 许可

MIT · by dxk
