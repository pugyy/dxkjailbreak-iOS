// dxkjailbreak · V1.6.0 插件协同诊断
// 检查：声明 vs 目录一致 / 重复包名 / 入口缺失；manifest 的 dir 字段与短名都认。
import fs from "node:fs";
import path from "node:path";

export function diagnose(root) {
	const issues = [];
	const pluginsDir = path.join(root, "plugins");
	const counts = { plugins: 0, ok: 0 };
	let subplugins = [];
	try {
		const pj = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8").replace(/^\uFEFF/, ""));
		subplugins = Array.isArray(pj.dsh?.subplugins) ? pj.dsh.subplugins : [];
	} catch (e) { issues.push({ code: "root-package", detail: String(e.message).slice(0, 120) }); }
	const dirs = fs.existsSync(pluginsDir) ? fs.readdirSync(pluginsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
	counts.plugins = dirs.length;
	const names = new Map();
	for (const d of dirs) {
		const pd = path.join(pluginsDir, d);
		let pkg = null;
		try { pkg = JSON.parse(fs.readFileSync(path.join(pd, "package.json"), "utf8").replace(/^\uFEFF/, "")); }
		catch (e) { issues.push({ code: "plugin-package", detail: `${d}: ${String(e.message).slice(0, 80)}` }); continue; }
		if (names.has(pkg.name)) issues.push({ code: "duplicate-name", detail: `${pkg.name}: ${names.get(pkg.name)} / ${d}` });
		names.set(pkg.name, d);
		const main = pkg.main || "index.js";
		if (!fs.existsSync(path.join(pd, main)) && !fs.existsSync(path.join(pd, "lib", "index.js")) && !fs.existsSync(path.join(pd, "lib"))) {
			issues.push({ code: "missing-main", detail: `${d}: ${main}` });
		}
		counts.ok++;
	}
	const dirSet = new Set(dirs);
	for (const ent of subplugins) {
		const name = typeof ent === "string" ? ent : ent?.name;
		const dirField = typeof ent === "object" ? ent?.dir : null;
		const short = String(name || "").replace(/^@[^/]+\//, "");
		if (dirField) {
			const df = String(dirField).replace(/^\.?\//, "").replace(/^plugins\//, "");
			if (dirSet.has(df)) continue;
		}
		if (!dirSet.has(short) && ![...names.keys()].includes(name)) issues.push({ code: "declared-missing", detail: String(name) });
	}
	for (const d of dirs) {
		const inDeclared = subplugins.some((ent) => {
			const nm = typeof ent === "string" ? ent : ent?.name;
			const df = typeof ent === "object" ? String(ent?.dir || "") : "";
			return String(nm || "").replace(/^@[^/]+\//, "") === d || df.endsWith("/" + d) || df === d;
		});
		if (!inDeclared) issues.push({ code: "undeclared-dir", detail: d });
	}
	return { ok: issues.length === 0, counts, issues };
}
