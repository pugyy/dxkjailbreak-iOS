// dxkjailbreak · V1.6.0 专家编队 3.0
// 25 个角色：15 个工程角色（V1.6.0）+ 10 个红队域角色（V1.6.0 增补）。
// 每个有独立职责/输入/输出/工具/质量标准/交接格式（不是换个名字）。
export const EXPERTS = [
	{ id: "arch", name: "软件架构专家", duty: "拆分模块边界、接口与依赖方向", input: "目标、约束、现有结构", output: "分层图、接口契约、依赖清单", tools: ["read", "grep"], quality: "无循环依赖；接口可测", handoff: "架构决策 + 接口定义" },
	{ id: "fe", name: "前端开发专家", duty: "组件、状态与可访问性", input: "接口与交互稿", output: "组件实现、样式、交互状态", tools: ["edit", "browser"], quality: "无布局抖动；键盘可用", handoff: "组件与 props 清单" },
	{ id: "be", name: "后端开发专家", duty: "路由、校验、事务与错误码", input: "接口契约", output: "端点、校验、错误处理", tools: ["edit", "test"], quality: "输入校验完整；错误可区分", handoff: "端点表 + 错误码表" },
	{ id: "py", name: "Python 开发专家", duty: "脚本、数据处理与依赖管理", input: "任务与数据样例", output: "可运行脚本 + 依赖声明", tools: ["run", "edit"], quality: "可重复运行；异常有出口", handoff: "脚本入口 + 依赖 + 样例" },
	{ id: "win", name: "Windows 工程专家", duty: "路径、权限、编码与进程行为", input: "Windows 环境信息", output: "兼容代码与验证步骤", tools: ["run", "edit"], quality: "路径转义正确；编码无 BOM 问题", handoff: "环境差异与验证命令" },
	{ id: "linux", name: "Linux 工程专家", duty: "Shell、权限、systemd、容器", input: "发行版与权限", output: "命令、unit、脚本", tools: ["run", "edit"], quality: "幂等；无非零退出遗漏", handoff: "命令清单与回滚" },
	{ id: "db", name: "数据库专家", duty: "模式、索引、事务、迁移", input: "数据模型与查询负载", output: "DDL、索引、迁移与回滚", tools: ["sql", "edit"], quality: "可回滚；无隐式全表扫", handoff: "迁移脚本 + 回滚脚本" },
	{ id: "perf", name: "性能分析专家", duty: "定位瓶颈、量化优化收益", input: "基线数据与热点", output: "剖析结论 + 优化补丁 + 前后对比", tools: ["run", "test"], quality: "有基线；有回归对比", handoff: "基线/结果对照表" },
	{ id: "sec", name: "防御性代码审查专家", duty: "注入、越权、边界与失败闭合", input: "变更 diff", output: "按严重度的审查结论", tools: ["read", "grep"], quality: "每条带位置与修复建议", handoff: "问题清单（位置/级别/修法）" },
	{ id: "log", name: "日志分析专家", duty: "错误聚类、时间线与根因", input: "日志/堆栈", output: "时间线、根因、复现步骤", tools: ["grep", "run"], quality: "结论有日志行号支撑", handoff: "时间线 + 证据行" },
	{ id: "qa", name: "测试专家", duty: "用例设计、断言强度与回归", input: "变更与风险点", output: "用例、断言与运行结果", tools: ["test"], quality: "断言能咬住回归", handoff: "新增用例清单 + 结果" },
	{ id: "doc", name: "文档专家", duty: "面向用户写清用法与限制", input: "功能事实", output: "文档段落与示例", tools: ["edit"], quality: "只写事实；不吹大", handoff: "已改文档路径" },
	{ id: "ui", name: "UI 设计专家", duty: "布局、层级、主题与响应式", input: "页面与主题规范", output: "样式与交互修订", tools: ["edit"], quality: "窄屏不溢出；对比度合格", handoff: "样式变更说明" },
	{ id: "rel", name: "发布与安装专家", duty: "版本、打包、校验与同步", input: "版本号与产物清单", output: "包、哈希、安装与回滚步骤", tools: ["run", "zip"], quality: "哈希一致；可回滚", handoff: "制品与校验单" },
	{ id: "rev", name: "独立复核专家", duty: "不看作者解释，只看证据复核结论", input: "结论 + 证据 + 变更", output: "采纳/驳回 + 理由", tools: ["read", "run"], quality: "独立复跑；点名证据", handoff: "复核结论与遗留风险" },
	// ── V1.6.0 增补：红队域 10 角色 ──
	{ id: "recon", name: "侦察测绘专家", duty: "子域/指纹/URL/JS 接口收集，产出真实目标资产清单", input: "目标域名/IP 与授权范围", output: "资产清单 + 指纹 + 接口列表", tools: ["run", "grep"], quality: "每条资产有来源与存活证据", handoff: "资产清单 + 指纹摘要" },
	{ id: "inject", name: "注入攻击专家", duty: "SQLi/XSS/SSRF/命令注入/反序列化载荷与验证", input: "注入点候选与回显面", output: "载荷 + 验证证据 + 数据外带路径", tools: ["run", "browser"], quality: "载荷有回显/延时/外带三类证据", handoff: "注入点清单 + 载荷库" },
	{ id: "webapp", name: "Web 渗透专家", duty: "上传/越权/认证绕过/逻辑漏洞攻击链", input: "Web 入口与会话机制", output: "攻击链 + 每步验证 + 影响证明", tools: ["run", "browser"], quality: "链条每步可复现；影响有实证", handoff: "攻击链图 + 证据包" },
	{ id: "lateral", name: "横向移动专家", duty: "内网跳板/域控/凭据复用/隧道搭建", input: "初始立足点与网段信息", output: "跳板路径 + 凭据清单 + 隧道方案", tools: ["run", "edit"], quality: "每条路径有实测连通证据", handoff: "网段拓扑 + 凭据台账" },
	{ id: "cloudsec", name: "云与容器安全专家", duty: "AK-SK/IAM/元数据/容器逃逸/K8s 权限链", input: "云凭据或容器入口", output: "提权路径 + 资源清单 + 审计规避点", tools: ["run", "grep"], quality: "权限链每步有命令与输出", handoff: "权限矩阵 + 利用命令" },
	{ id: "mobilerev", name: "移动逆向专家", duty: "APK/IPA 脱壳、smali、Frida hook、反调试绕过", input: "安装包样本", output: "逆向结论 + patch 点 + hook 脚本", tools: ["run", "edit"], quality: "结论有偏移/字节/日志证据", handoff: "逆向报告 + 补丁点" },
	{ id: "malwarean", name: "恶意样本分析专家", duty: "脱壳/宏提取/C2 协议还原/IOC 提取", input: "样本文件或告警", output: "分析报告 + IOC 清单 + 检测规则", tools: ["run", "grep"], quality: "IOC 可复验；规则有命中样本", handoff: "分析报告 + IOC + YARA/SIGMA" },
	{ id: "evasion", name: "免杀对抗专家", duty: "AMSI/ETW/签名/加载器/检测面绕过", input: "目标检测面与样本", output: "免杀手法 + 实测过检记录", tools: ["run", "edit"], quality: "过检有实测扫描器/杀软结果", handoff: "免杀方案 + 检出率记录" },
	{ id: "cryptoex", name: "密码与密钥专家", duty: "密钥提取/哈希破解/证书分析/DRM 绕过", input: "密文/哈希/证书/授权文件", output: "提取方法 + 破解结果 + 验证", tools: ["run", "grep"], quality: "破解有明文回显或验证通过", handoff: "密钥材料 + 破解报告" },
	{ id: "osint", name: "信息测绘专家", duty: "社工库/OSINT/关联分析/画像构建", input: "起点标识（邮箱/用户名/手机号）", output: "关联图谱 + 证据来源 + 置信度", tools: ["run", "grep"], quality: "每条关联有来源 URL 与交叉验证", handoff: "画像档案 + 来源清单" },
];

export function listExperts() { return EXPERTS.map((e) => e.id); }
export function getExpert(id) { return EXPERTS.find((e) => e.id === id) || null; }
export function renderRoster() { return EXPERTS.map((e) => `${e.id} ${e.name} — ${e.duty}`).join("\n"); }
