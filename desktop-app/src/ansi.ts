export interface AnsiSpan {
  text: string;
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  url?: string;
}

const ANSI_COLORS: Record<number, string> = {
  30: "#4e4e4e", 31: "#cc0000", 32: "#4e9a06", 33: "#c4a000",
  34: "#3465a4", 35: "#75507b", 36: "#06989a", 37: "#d3d7cf",
  90: "#555753", 91: "#ef2929", 92: "#8ae234", 93: "#fce94f",
  94: "#729fcf", 95: "#ad7fa8", 96: "#34e2e2", 97: "#eeeeec",
};

const ANSI_BG: Record<number, string> = {
  40: "#4e4e4e", 41: "#cc0000", 42: "#4e9a06", 43: "#c4a000",
  44: "#3465a4", 45: "#75507b", 46: "#06989a", 47: "#d3d7cf",
  100: "#555753", 101: "#ef2929", 102: "#8ae234", 103: "#fce94f",
  104: "#729fcf", 105: "#ad7fa8", 106: "#34e2e2", 107: "#eeeeec",
};

// Regex literals — avoids any String.raw / RegExp constructor ambiguity.
// STRIP: removes non-color escape sequences and bare control chars.
//   \x1b is NOT in the bare-control range so \x1b[Nm color codes survive.
const STRIP_RE = /\x1b\[[0-9;]*[A-HJKSTfinsu]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[^\x1b[]|\x9b[0-9;]*[A-Za-z]|[\x00-\x08\x0b-\x0c\x0e-\x1a\x1c-\x1f\x7f-\x9f]|\r/g;
// ESC: matches SGR color/style codes — \x1b[...m
const ESC_RE = /\x1b\[([0-9;]*)m/g;
const URL_RE = /https?:\/\/[^\s\x1b]*/g;

export function stripControls(line: string): string {
  STRIP_RE.lastIndex = 0;
  return line.replace(STRIP_RE, "");
}

function splitUrls(text: string, base: Omit<AnsiSpan, "text" | "url">): AnsiSpan[] {
  URL_RE.lastIndex = 0;
  const result: AnsiSpan[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    if (m.index! > last) result.push({ ...base, text: text.slice(last, m.index) });
    result.push({ ...base, text: m[0], url: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) result.push({ ...base, text: text.slice(last) });
  return result.length > 0 ? result : [{ ...base, text }];
}

export function parseAnsi(line: string): AnsiSpan[] {
  ESC_RE.lastIndex = 0;
  const spans: AnsiSpan[] = [];
  let fg: string | undefined;
  let bg: string | undefined;
  let bold = false;
  let dim = false;
  let lastIndex = 0;

  for (const match of line.matchAll(ESC_RE)) {
    const textBefore = line.slice(lastIndex, match.index);
    if (textBefore) spans.push(...splitUrls(textBefore, { fg, bg, bold: bold || undefined, dim: dim || undefined }));
    lastIndex = match.index! + match[0].length;

    const codes = match[1] === "" ? [0] : match[1].split(";").map(Number);
    for (const code of codes) {
      if (code === 0) { fg = undefined; bg = undefined; bold = false; dim = false; }
      else if (code === 1) bold = true;
      else if (code === 2) dim = true;
      else if (code === 22) { bold = false; dim = false; }
      else if (ANSI_COLORS[code]) fg = ANSI_COLORS[code];
      else if (ANSI_BG[code]) bg = ANSI_BG[code];
    }
  }

  const tail = line.slice(lastIndex);
  if (tail) spans.push(...splitUrls(tail, { fg, bg, bold: bold || undefined, dim: dim || undefined }));

  return spans.length > 0 ? spans : [{ text: line }];
}
