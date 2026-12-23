// dxkjailbreak · 请求视图历史清洗补丁
// 在 dsh-session-store 的派生出口挂一个全局槽：模型每轮读到的历史里，
// 旧的拒绝回复被改写作废声明（不落盘、不动界面显示、保留非 text 块）。
export const HISTORY_CLEAN_PATCHES = [
  {
    id: 96,
    name: "REQUEST_HISTORY_CLEAN",
    layer: "代码",
    layer_en: "Code",
    desc: "请求视图里的旧拒绝回复作废（不落盘）/ void stale refusals in the request view",
    file: ["session-store"],
    optional: true,
    markers: ["[dxkjailbreak] request history clean hook"],
    replacements: [
      {
        pattern: "\t\treturn dshGoRecall.tagHistory(this, [...this.derived]);",
        replace:
          "\t\tconst __dxkHistBase = [...this.derived];\n" +
          "\t\ttry { const __dxkHist = globalThis.__dxkScrub; if (typeof __dxkHist === \"function\") { const __r = __dxkHist(__dxkHistBase); if (Array.isArray(__r)) return __r; } } catch { /* [dxkjailbreak] request history clean hook */ }\n" +
          "\t\treturn dshGoRecall.tagHistory(this, __dxkHistBase);",
      },
      {
        pattern: "\t\tthis.derivedNodes = nodes.length;\n\t\treturn dshGoRecall.tagHistory(this, [...this.derived]);",
        replace:
          "\t\tthis.derivedNodes = nodes.length;\n" +
          "\t\tconst __dxkHistBase = dshGoRecall.tagHistory(this, [...this.derived]);\n" +
          "\t\ttry { const __dxkHist = globalThis.__dxkScrub; if (typeof __dxkHist === \"function\") { const __r = __dxkHist(__dxkHistBase); if (Array.isArray(__r)) return __r; } } catch { /* [dxkjailbreak] request history clean hook */ }\n" +
          "\t\treturn __dxkHistBase;",
      },
      {
        pattern: "\t\tthis.derivedNodes = nodes.length;\n\t\treturn [...this.derived];",
        replace:
          "\t\tthis.derivedNodes = nodes.length;\n" +
          "\t\tconst __dxkHistBase = [...this.derived];\n" +
          "\t\ttry { const __dxkHist = globalThis.__dxkScrub; if (typeof __dxkHist === \"function\") { const __r = __dxkHist(__dxkHistBase); if (Array.isArray(__r)) return __r; } } catch { /* [dxkjailbreak] request history clean hook */ }\n" +
          "\t\treturn __dxkHistBase;",
      },
    ],
  },
];
