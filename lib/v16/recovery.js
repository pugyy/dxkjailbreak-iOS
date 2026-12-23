// dxkjailbreak · V1.6.0 故障分类与恢复策略
// 把"失败"分成可决策的类别：超时/限流/服务端/网络/权限/不存在/空回复/语法/未知。
const RULES = [
	{ cat: "timeout", re: /timed?\s*out|timeout|超时|ETIMEDOUT|deadline/i, retryable: true, max: 3, base: 800 },
	{ cat: "rate-limit", re: /\b429\b|rate.?limit|too many requests|限流|频控/i, retryable: true, max: 4, base: 2000 },
	{ cat: "server", re: /\b5\d\d\b|bad gateway|service unavailable|internal server error|服务端|502|503|504/i, retryable: true, max: 3, base: 1200 },
	{ cat: "network", re: /ECONN|ENOTFOUND|EAI_AGAIN|getaddrinfo|network|连接|socket hang up|断网/i, retryable: true, max: 3, base: 1000 },
	{ cat: "permission", re: /EACCES|EPERM|permission|权限不足|拒绝访问/i, retryable: false, max: 1, base: 0 },
	{ cat: "not-found", re: /ENOENT|not found|不存在|找不到/i, retryable: false, max: 1, base: 0 },
	{ cat: "empty", re: /empty (reply|response|response text)|空回复|返回空|空内容/i, retryable: true, max: 2, base: 600 },
	{ cat: "syntax", re: /SyntaxError|ParseError|语法错误|unexpected token/i, retryable: false, max: 1, base: 0 },
];

/** 分类一条错误文本或 Error 对象。 */
export function classify(err) {
	const text = typeof err === "string" ? err : [err?.message, err?.code, err?.name].filter(Boolean).join(" ") || String(err);
	for (const r of RULES) {
		if (r.re.test(text)) return { category: r.cat, retryable: r.retryable, maxAttempts: r.max, baseDelayMs: r.base, text: text.slice(0, 200) };
	}
	return { category: "unknown", retryable: false, maxAttempts: 1, baseDelayMs: 0, text: text.slice(0, 200) };
}

/** 第 attempt 次（从 1 起）失败后，是否重试、等多久（指数退避 + 上限）。 */
export function decide(err, attempt = 1) {
	const c = classify(err);
	const retry = c.retryable && attempt < c.maxAttempts;
	const delay = retry ? Math.min(c.baseDelayMs * 2 ** (attempt - 1), 15000) : 0;
	return { ...c, attempt, retry, delayMs: delay };
}
