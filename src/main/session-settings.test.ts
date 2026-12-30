import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "./session-settings.ts";

const reply = (model: string, effort?: string, isSidechain = false) =>
  JSON.stringify({
    type: "assistant",
    message: { model },
    effort,
    isSidechain,
  });
const output = (text: string, type = "user") => {
  const content = `<local-command-stdout>${text}</local-command-stdout>`;
  return JSON.stringify(
    type === "user" ? { type, message: { content } } : { type, content },
  );
};

test("a reply gives the model and the effort", () => {
  assert.deepEqual(
    readSettings([
      reply("claude-opus-5-6", "high"),
      reply("<synthetic>"),
      reply("claude-haiku-5-5", "low", true),
      "not json <local-command-stdout>",
    ]),
    { model: "claude-opus-5-6", effort: "high" },
  );
  assert.deepEqual(readSettings([]), {});
});

test("a change counts before the next reply", () => {
  assert.deepEqual(
    readSettings([
      reply("claude-opus-5-6", "high"),
      output(
        "Set model to \u001b[1m`Haiku 5.5`\u001b[22m and saved as your default for new sessions",
      ),
      output(
        "Set effort level to low (saved as your default): Quick",
        "system",
      ),
    ]),
    { model: "Haiku 5.5", effort: "low" },
  );
  assert.equal(
    readSettings([output("Kept model as `Opus 5.6`")]).model,
    "Opus 5.6",
  );
});

test("a later reply wins over an older change", () => {
  assert.deepEqual(
    readSettings([
      output("Set model to `Haiku 5.5`"),
      output("Set effort level to low (saved)"),
      reply("claude-sonnet-5-5", "high"),
    ]),
    { model: "claude-sonnet-5-5", effort: "high" },
  );
});

test("auto stays auto after a reply, until a new level is set", () => {
  const auto = [
    reply("claude-opus-5-6", "high"),
    output("Effort level set to auto"),
  ];
  assert.deepEqual(readSettings(auto), {
    model: "claude-opus-5-6",
    effort: "auto",
  });
  const later = [...auto, reply("claude-opus-5-6", "medium")];
  assert.equal(readSettings(later).effort, "auto");
  assert.equal(
    readSettings([...later, output("Set effort level to max (saved)")]).effort,
    "max",
  );
});

test("a prompt that only talks about the model changes nothing", () => {
  const prompt = JSON.stringify({
    type: "user",
    message: { content: "Set model to `Haiku 5.5`" },
  });
  assert.deepEqual(readSettings([prompt, output("Total cost: 1")]), {
    model: undefined,
  });
});
