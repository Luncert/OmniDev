import { describe, it, expect } from "vitest";
import { parseAnsi } from "./ansi";

describe("parseAnsi", () => {
  // ── plain text ────────────────────────────────────────────────
  it("returns single span for plain text with no escape codes", () => {
    expect(parseAnsi("hello world")).toEqual([{ text: "hello world" }]);
  });

  it("returns single span for empty string", () => {
    expect(parseAnsi("")).toEqual([{ text: "" }]);
  });

  // ── foreground colors ─────────────────────────────────────────
  it("applies foreground color", () => {
    const result = parseAnsi("\x1b[31mred text\x1b[0m");
    expect(result[0]).toMatchObject({ text: "red text", fg: "#cc0000" });
  });

  it("applies bright foreground color", () => {
    const result = parseAnsi("\x1b[91mbright red\x1b[0m");
    expect(result[0]).toMatchObject({ text: "bright red", fg: "#ef2929" });
  });

  // ── background colors ─────────────────────────────────────────
  it("applies background color", () => {
    const result = parseAnsi("\x1b[42mgreen bg\x1b[0m");
    expect(result[0]).toMatchObject({ text: "green bg", bg: "#4e9a06" });
  });

  // ── bold / dim ────────────────────────────────────────────────
  it("applies bold", () => {
    const result = parseAnsi("\x1b[1mbold\x1b[0m");
    expect(result[0]).toMatchObject({ text: "bold", bold: true });
  });

  it("applies dim", () => {
    const result = parseAnsi("\x1b[2mdim\x1b[0m");
    expect(result[0]).toMatchObject({ text: "dim", dim: true });
  });

  it("resets bold and dim with code 22", () => {
    const result = parseAnsi("\x1b[1mbold\x1b[22mnormal");
    expect(result[0]).toMatchObject({ bold: true });
    expect(result[1]).toMatchObject({ text: "normal", bold: undefined, dim: undefined });
  });

  // ── reset ─────────────────────────────────────────────────────
  it("resets all attributes with code 0", () => {
    const result = parseAnsi("\x1b[31;1mcolored bold\x1b[0mplain");
    const last = result[result.length - 1];
    expect(last).toEqual({ text: "plain" });
  });

  it("bare ESC[ with no code is treated as reset", () => {
    const result = parseAnsi("\x1b[31mred\x1b[mback");
    expect(result[1]).toEqual({ text: "back" });
  });

  // ── compound codes ────────────────────────────────────────────
  it("applies fg and bold from compound code sequence", () => {
    const result = parseAnsi("\x1b[1;32mgreen bold");
    expect(result[0]).toMatchObject({ text: "green bold", fg: "#4e9a06", bold: true });
  });

  it("applies fg and bg together", () => {
    const result = parseAnsi("\x1b[33;42myellow on green");
    expect(result[0]).toMatchObject({ fg: "#c4a000", bg: "#4e9a06" });
  });

  // ── text segments around escapes ─────────────────────────────
  it("preserves text before and after escape sequence", () => {
    const result = parseAnsi("before\x1b[32mmiddle\x1b[0mafter");
    expect(result.map((s) => s.text)).toEqual(["before", "middle", "after"]);
  });

  it("carries color state across multiple plain segments", () => {
    const result = parseAnsi("\x1b[34mblue1 blue2");
    expect(result[0]).toMatchObject({ text: "blue1 blue2", fg: "#3465a4" });
  });

  // ── no empty spans from leading/trailing escapes ──────────────
  it("does not produce empty-text spans for leading escape", () => {
    const result = parseAnsi("\x1b[32mtext");
    expect(result.every((s) => s.text !== "" || result.length === 1)).toBe(true);
  });

  // ── unknown codes are ignored ─────────────────────────────────
  it("ignores unknown SGR codes without crashing", () => {
    expect(() => parseAnsi("\x1b[99mtext\x1b[0m")).not.toThrow();
    const result = parseAnsi("\x1b[99mtext\x1b[0m");
    expect(result[0].text).toBe("text");
  });
});
