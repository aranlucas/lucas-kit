// Whether a bash command line waits on a foreground `sleep`, the way a model
// polls for a background agent it should leave alone.
//
// A token rule, not a shell parser. After heredoc bodies, quoted strings, and
// comments are removed, the word `sleep` followed by a literal duration of
// MIN_WAIT_S or more blocks, anywhere in the line, unless that sleep itself is
// directly backgrounded (`sleep 30 &`, never `&&` or `&>`). It errs toward
// blocking: a wrongly blocked command costs one rephrased turn, a missed poll
// loop costs minutes. Known misses: a sleep inside a quoted script such as
// `bash -c 'sleep 30'`, a quoted duration (`sleep "30"`), a variable duration
// (`sleep $N`), and a poll loop of sleeps under two seconds. Known over-blocks:
// a sleep inside a backgrounded group (`(sleep 30; echo done) &`), a
// backgrounded sleep with a redirection before the `&`, and
// `timeout 5 sleep 30`. test/pi/sleep-wait.test.mjs lists each, so changing
// one is a visible decision.
const MIN_WAIT_S = 2;
const SLEEP_UNITS = { "": 1, s: 1, m: 60, h: 3600, d: 86400 };

// Seconds a literal sleep argument asks for (30, 2.5, 1m, 1m30s, infinity);
// 0 when it is not a literal.
function sleepSeconds(arg: string): number {
  if (/^inf(inity)?$/.test(arg)) return Infinity;
  const parts = arg.match(/\d*\.?\d+[smhd]?/g);
  if (!parts || parts.join("") !== arg) return 0;
  return parts.reduce((sum, part) => {
    const unit = /[smhd]$/.exec(part)?.[0] ?? "";
    // SAFETY: the suffix is [smhd] or empty, exactly the keys of SLEEP_UNITS.
    return (
      sum +
      Number(part.slice(0, part.length - unit.length)) *
        SLEEP_UNITS[unit as keyof typeof SLEEP_UNITS]
    );
  }, 0);
}

// Sticky, so each `<<` reads its delimiter without copying the rest of the line.
const DELIMITER = /-?\s*(?:"([^"]+)"|'([^']+)'|((?:\\.|[^\s;|&<>()"'\\])+))/y;

// The delimiter of a heredoc whose `<<` ends at `at`, or undefined. It may be
// quoted, backslash-escaped, or hyphenated. An all-digit word is read as a
// shift, which can only leave a body scanned, and that errs toward blocking.
function heredocDelimiter(line: string, at: number): string | undefined {
  DELIMITER.lastIndex = at;
  const m = DELIMITER.exec(line);
  const word = m?.[1] ?? m?.[2] ?? m?.[3]?.replaceAll(/\\(.)/g, "$1");
  return word === undefined || /^\d+$/.test(word) ? undefined : word;
}

// What is open where a line starts, innermost last: a quote (`$` for $'...'), or
// a parenthesis of a substitution inside double quotes. And the delimiters of
// the heredocs whose bodies follow. scanLine updates both.
interface ShellState {
  open: string[];
  terminators: string[];
}

// One line with its comment removed and each quoted string replaced by "". A
// `<<` inside quotes, a comment, a here-string (`<<<`), or arithmetic
// (`$((1<<3))`) opens no heredoc, but one inside a quoted "$(...)" does.
function scanLine(line: string, { open, terminators }: ShellState): string {
  let out = "";
  // Parentheses open since a `((`, which starts arithmetic.
  let arithmetic = 0;
  const keep = (text: string) => {
    if (!open.length) out += text;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const quote = open.at(-1);
    if (quote !== undefined && quote !== "(") {
      if (c === "\\" && quote !== "'") i++;
      else if (c === (quote === "$" ? "'" : quote)) {
        open.pop();
        keep('""');
      } else if (quote === '"' && c === "$" && line[i + 1] === "(") {
        open.push("(");
        if (line[i + 2] === "(") arithmetic++;
        i++;
      }
    } else if (c === "\\") {
      keep(c + (line[i + 1] ?? ""));
      i++;
    } else if (c === '"') open.push(c);
    else if (c === "'") open.push(line[i - 1] === "$" ? "$" : c);
    else if (c === "#" && (i === 0 || /[\s;&|(]/.test(line[i - 1]))) break;
    else if (c === "<" && line[i + 1] === "<") {
      const hereString = line[i + 2] === "<";
      keep(hereString ? "<<<" : "<<");
      i += hereString ? 2 : 1;
      if (hereString || arithmetic > 0) continue;
      const delimiter = heredocDelimiter(line, i + 1);
      if (delimiter !== undefined) terminators.push(delimiter);
    } else {
      keep(c);
      if (c === "(") {
        if (quote) open.push(c);
        if (arithmetic > 0 || line[i + 1] === "(") arithmetic++;
      } else if (c === ")") {
        if (quote) open.pop();
        if (arithmetic > 0) arithmetic--;
      }
    }
  }
  return out;
}

// The command text the shell would run: heredoc bodies, quoted strings, and
// comments removed, one pass over the lines so the cost stays linear. Quotes
// carry over line ends, and an unterminated one drops the rest. The line that
// opens a heredoc is kept, since commands can follow the `<<`.
function shellText(command: string): string {
  const kept: string[] = [];
  const state: ShellState = { open: [], terminators: [] };
  for (const line of command.split("\n")) {
    // A body starts after the line that closes a quote opened beside its `<<`.
    const inQuote = (state.open.at(-1) ?? "(") !== "(";
    if (state.terminators.length && !inQuote) {
      if (line.trim() === state.terminators[0]) state.terminators.shift();
      continue;
    }
    kept.push(scanLine(line, state));
  }
  return kept.join("\n");
}

export function isForegroundWait(command: string): boolean {
  for (const m of shellText(command).matchAll(/\bsleep\s+([^\s;|&()<>]+)\s*(&(?![&>]))?/g)) {
    if (m[2] === undefined && sleepSeconds(m[1]) >= MIN_WAIT_S) return true;
  }
  return false;
}
