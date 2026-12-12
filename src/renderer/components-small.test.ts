import assert from "node:assert/strict";
import { test } from "node:test";
import type { KeyboardEvent } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { pressable } from "./components/a11y.ts";
import { StateDot } from "./components/StateDot.tsx";

const html = (element: Parameters<typeof renderToStaticMarkup>[0]): string =>
  renderToStaticMarkup(element);

test("a state cell has a text label for each state", () => {
  assert.match(
    html(createElement(StateDot, { state: "working" })),
    /class="dot working".*aria-label="Working".*title="Working"/,
  );
  assert.match(
    html(createElement(StateDot, { state: "waiting" })),
    /aria-label="Waiting for you"/,
  );
  assert.match(
    html(createElement(StateDot, { state: "ready" })),
    /aria-label="Ready"/,
  );
});

test("a state cell can have its own label, or be only decoration", () => {
  assert.match(
    html(createElement(StateDot, { state: "ready", label: "Done" })),
    /aria-label="Done"/,
  );
  const decoration = html(
    createElement(StateDot, { state: "working", decorative: true }),
  );
  assert.match(decoration, /aria-hidden="true"/);
  assert.doesNotMatch(decoration, /aria-label|title=/);
});

function key(name: string, same = true): KeyboardEvent {
  const target = {};
  let prevented = false;
  return {
    key: name,
    target,
    currentTarget: same ? target : {},
    preventDefault: () => {
      prevented = true;
    },
    get defaultPrevented() {
      return prevented;
    },
  } as unknown as KeyboardEvent;
}

test("Enter and Space activate a pressable element, and other keys do not", () => {
  // Arrange
  let activated = 0;
  const props = pressable(() => {
    activated += 1;
  });

  // Act
  const enter = key("Enter");
  props.onKeyDown(enter);
  props.onKeyDown(key(" "));
  props.onKeyDown(key("a"));

  // Assert
  assert.equal(props.role, "button");
  assert.equal(props.tabIndex, 0);
  assert.equal(activated, 2);
  assert.equal(enter.defaultPrevented, true);
});

test("a key that a child element receives does not activate the parent", () => {
  let activated = 0;
  const props = pressable(() => {
    activated += 1;
  });
  props.onKeyDown(key("Enter", false));
  assert.equal(activated, 0);
});
