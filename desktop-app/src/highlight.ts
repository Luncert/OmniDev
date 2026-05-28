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
export let grammarReady = false;

export function initHighlight(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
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
    grammarReady = true;
  })();
  return initPromise;
}

// ── per-line highlight ───────────────────────────────────────────────────────

// Simple LRU cache for tokenization results.
// Logs often contain repeated lines (heartbeats, polling, stack frames).
// Cap at 2000 entries to bound memory (~2MB at ~1KB per entry).
const CACHE_MAX = 2000;
const hlCache = new Map<string, HighlightSpan[]>();

export function highlightLine(line: string): HighlightSpan[] {
  if (!grammar) return [];
  const cached = hlCache.get(line);
  if (cached) return cached;
  const { tokens } = grammar.tokenizeLine(line, INITIAL);
  const spans: HighlightSpan[] = [];
  for (const token of tokens) {
    const cls = scopeToClass(token.scopes);
    if (cls) spans.push({ start: token.startIndex, end: token.endIndex, cls });
  }
  if (hlCache.size >= CACHE_MAX) {
    // Evict oldest entry (Map preserves insertion order).
    hlCache.delete(hlCache.keys().next().value!);
  }
  hlCache.set(line, spans);
  return spans;
}

function scopeToClass(scopes: string[]): string | undefined {
  for (const s of scopes) {
    if (s.startsWith("log.")) return s.replace(/\./g, "-");
  }
}
