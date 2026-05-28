// ANSI stripping is now done in Rust (service_manager.rs::strip_ansi).
// This module is kept as a no-op shim so existing imports compile.

export interface AnsiSpan {
  text: string;
}

export function stripControls(line: string): string {
  return line;
}

export function parseAnsi(line: string): AnsiSpan[] {
  return [{ text: line }];
}
