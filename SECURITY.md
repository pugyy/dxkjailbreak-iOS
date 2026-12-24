# Security Policy

## Supported versions

Security fixes are delivered on the current release and on `main`. This policy deliberately tracks the latest release rather than naming a fixed version number, so it stays current as releases move forward.

| Channel | Supported |
|---|---|
| Latest release | ✅ |
| `main` | ✅ |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Use GitHub's private channel:

1. Go to the **Security** tab of this repository
2. Click **Report a vulnerability** (Private vulnerability reporting)
3. Describe: affected version, file/route involved, reproduction steps, observed impact

If private reporting is unavailable, open a minimal issue asking for a private contact channel — do **not** include exploit details in the issue itself.

### What to include

- `dxkjailbreak-iOS` version (`package.json`), the dsh-go version, and the bundled DSH version
- iOS device and the dsh-go local engine
- The exact command or UI path that triggers the issue
- Whether the issue requires local access, an authenticated host, or a crafted file

### Response

| Stage | Target |
|---|---|
| Acknowledgement | within 7 days |
| Triage and severity | within 14 days |
| Fix or mitigation guidance | depends on severity, typically within 30 days |

## Scope

**In scope**

- The installer (`install.mjs`) — path handling, privilege boundaries, filesystem writes outside the intended targets
- The armor engine (`lib/`, `lib/patches/`, `lib/v16/`) — prompt injection, the pre-step channel, host patch apply/revert; anything that can corrupt a dsh-go / DSH installation
- The HTTP routes (`/dxkjailbreak/rewind`, `/dxkjailbreak/conversations`) — origin checks, session-directory validation, traversal or destructive actions reachable from them
- The web client (`client.js`) — the two entries it registers: the rewind button and the delete-conversation menu (XSS, unsafe HTML injection, data exfiltration)
- Destructive paths: session deletion (delete conversation), rewind, patch apply/revert — anything that can corrupt a host installation or a user's session data

**Out of scope**

- The desktop `dxkjailbreak` project — report it in that repository
- Findings that require an already-compromised host, physical access, or a malicious local administrator
- Missing hardening headers with no demonstrated impact
- Behaviour that is intentional and documented (for example: applying host patches, writing the home instruction files) — those are the product's purpose, not a vulnerability

## Handling

- Reports are triaged against the current `main` branch
- Fixes land in `main` and are described in the release notes
- Credit is given in the release notes unless you ask to stay anonymous
- No bug bounty is offered; this is a single-maintainer open-source project

## 中文说明

**支持版本**：当前发布版与 `main` 分支。

**报告方式**：请勿公开提交 issue。走本仓库 **Security** 标签页 → **Report a vulnerability**（私密报告入口）。若私密入口不可用，可开一个不含细节的 issue 索取私密联系方式。

**请附上**：版本号（`package.json`）、dsh-go 版本与内置 DSH 版本、iOS 设备与 dsh-go 本地引擎、触发命令或 UI 路径、是否需要本地权限或构造文件。

**响应时限**：7 天内确认，14 天内定级，修复或缓解建议通常 30 天内给出（视严重程度）。

**范围内**：安装器（路径处理 / 权限边界 / 越界写入）、破甲引擎（提示词注入、pre-step 通道、宿主补丁应用与回滚）、HTTP 路由（`/dxkjailbreak/rewind`、`/dxkjailbreak/conversations`：同源校验、会话目录校验、越权或破坏性动作）、Web 客户端（`client.js` 注册的回退按钮与删除对话菜单——XSS、不安全 HTML 注入、数据外泄）、破坏性路径（删除对话、回退、补丁应用与回滚）。

**范围外**：桌面版 `dxkjailbreak` 项目（请到对应仓库报告）、需要已失陷主机或物理访问的问题、无实际影响的加固建议、以及产品文档中已说明的设计行为（例如应用宿主补丁、写入 home 指令文件——那是它的用途，不是漏洞）。

**处理**：基于 `main` 分支定级，修复随版本说明公布；除要求匿名外会在发布说明中致谢。本项目为单人维护的开源项目，无赏金计划。
