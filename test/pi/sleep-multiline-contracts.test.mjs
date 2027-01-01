import { expect, test } from "vitest";

import { isForegroundWait } from "@/plugins/pstack/pi/sleep-wait.ts";

test.each([
  'echo "a\nb"; sleep 30',
  "echo 'a\nb'; sleep 30",
  "echo $'it\\'s\nb'; sleep 30",
  'echo "a \\" b\nc"\nsleep 30',
  'git commit -m "$(cat <<\'EOF\'\nfix "it\nEOF\n)" && sleep 30',
  'echo "$((x << y))\n"\nsleep 30',
  'echo "$( (ls) )\n"; sleep 30',
  'echo "$(ls))\n"; sleep 30',
  "cat <<A <<B\na\nA\nit's\nB\nsleep 30",
  'cat <<EOF "a\nb"\nbody\nEOF\nsleep 30',
  "echo a;# don't\nsleep 30",
  "(# don't\nsleep 30\n)",
])("a wait after a multi-line string or heredoc blocks: %j", (command) => {
  expect(isForegroundWait(command)).toBe(true);
});

test.each([
  'git commit -m "poll less\n\nsleep 30 was too long"',
  "git commit -m 'poll less\n\nsleep 30 was too long'",
  'git commit -m "$(cat <<\'EOF\'\npoll less\n\nsleep 30 was "too" long\nEOF\n)"',
  "cat <<A <<B\na\nA\nsleep 30\nB",
])("a sleep inside a multi-line string or heredoc does not block: %j", (command) => {
  expect(isForegroundWait(command)).toBe(false);
});
