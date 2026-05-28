import { Registry, parseRawGrammar, INITIAL, IGrammar } from "vscode-textmate";
import { loadWASM, OnigScanner, OnigString } from "vscode-oniguruma";
import logLang from "./log-lang.xml?raw";

export interface HighlightSpan {
  start: number;
  end: number;
  cls: string;
}

// ── grammar init ────────────────────────────────────────────────────────────

let grammar: IGrammar | null = null;
let initPromise: Promise<void> | null = null;

export function initHighlight(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    // vscode-oniguruma ships the wasm file; Vite serves it as a static asset via ?url
    const wasmModule = await import("vscode-oniguruma/release/onig.wasm?url");
    const wasmBinUrl: string = wasmModule.default;
    const wasmResponse = await fetch(wasmBinUrl);
    await loadWASM(wasmResponse);

    const registry = new Registry({
      onigLib: Promise.resolve({
        createOnigScanner: (patterns: string[]) => new OnigScanner(patterns),
        createOnigString: (s: string) => new OnigString(s),
      }),
      loadGrammar: async (scopeName: string) => {
        if (scopeName === "text.log") return parseRawGrammar(logLang);
        return null;
      },
    });

    grammar = await registry.loadGrammar("text.log");
  })();
  return initPromise;
}

// ── per-line highlight ───────────────────────────────────────────────────────

export function highlightLine(line: string): HighlightSpan[] {
  if (!grammar) return [];
  const { tokens } = grammar.tokenizeLine(line, INITIAL);
  const spans: HighlightSpan[] = [];
  for (const token of tokens) {
    const cls = scopeToClass(token.scopes);
    if (cls) spans.push({ start: token.startIndex, end: token.endIndex, cls });
  }
  return spans;
}

function scopeToClass(scopes: string[]): string | undefined {
  for (const s of scopes) {
    if (s.startsWith("log.")) return s.replace(/\./g, "-");
  }
}
