// A stand-in for the `claude` command in the e2e tests. It prints a marker and echoes every input, so a test can see what the terminal sends.
console.log("HIVE-E2E-READY");
// The arguments show as a line, so a test can see the session id and the parent that Hive put in the command.
if (process.argv.length > 2) {
  console.log(`args:${process.argv.slice(2).join(" ")}`);
}
// The argument "raw" gives each key at once, like the real prompt of Claude Code. Without it, the terminal collects a whole line.
if (process.argv.includes("raw") && process.stdin.isTTY) {
  process.stdin.setRawMode(true);
}
// The argument "prompt" draws the prompt of Claude Code under the output, with the last key in it when it is a letter.
const drawsPrompt = process.argv.includes("prompt");
const history = ["HIVE-E2E-READY"];
function drawPrompt(text) {
  const rule = "─".repeat(20);
  const above = [...history, rule].join("\r\n");
  const column = 3 + text.length;
  process.stdout.write(
    `\x1b[2J\x1b[H${above}\r\n❯ ${text}\r\n${rule}\x1b[1A\x1b[${column}G`,
  );
}
if (drawsPrompt) {
  drawPrompt("");
}
process.stdin.on("data", (chunk) => {
  if (drawsPrompt) {
    history.push(`echo:${JSON.stringify(String(chunk))}`);
    drawPrompt(/^[a-z]$/.test(String(chunk)) ? String(chunk) : "");
    return;
  }
  process.stdout.write(`echo:${JSON.stringify(String(chunk))}\n`);
});
// A size change of the terminal shows as a line, so a test can see the size that the process has.
process.stdout.on("resize", () =>
  console.log(`size:${process.stdout.columns}x${process.stdout.rows}`),
);
// The fake must not outlive its terminal. A process that stays behind keeps the folder of the test in use on Windows.
process.stdin.on("end", () => process.exit(0));
process.stdin.on("close", () => process.exit(0));
setInterval(() => undefined, 1000000);
