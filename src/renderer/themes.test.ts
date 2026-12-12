import assert from "node:assert/strict";
import { test } from "node:test";
import { TAGS, THEMES, tagColor, themeNamed, toXtermTheme } from "./themes.ts";

test("every theme has a name, two colors and sixteen ansi colors", () => {
  assert.ok(THEMES.length >= 6);
  const names = new Set<string>();
  for (const theme of THEMES) {
    assert.ok(theme.name, "a theme has a name");
    assert.equal(names.has(theme.name), false, `${theme.name} is unique`);
    names.add(theme.name);
    assert.match(theme.background, /^#[0-9a-f]{6}$/i, theme.name);
    assert.match(theme.foreground, /^#[0-9a-f]{6}$/i, theme.name);
    assert.equal(theme.ansi.length, 16, theme.name);
  }
});

test("a theme is found by its name, and any other name gives the first theme", () => {
  assert.equal(themeNamed("Nord").name, "Nord");
  assert.equal(themeNamed("No such theme"), THEMES[0]);
  assert.equal(themeNamed(null), THEMES[0]);
  assert.equal(themeNamed(undefined), THEMES[0]);
});

test("a theme becomes an xterm theme with the ansi colors in order", () => {
  // Arrange
  const theme = themeNamed("Dracula");

  // Act
  const xterm = toXtermTheme(theme);

  // Assert
  assert.equal(xterm.background, theme.background);
  assert.equal(xterm.foreground, theme.foreground);
  assert.equal(xterm.cursor, theme.foreground);
  assert.equal(xterm.selectionBackground, `${theme.foreground}40`);
  assert.equal(xterm.black, theme.ansi[0]);
  assert.equal(xterm.red, theme.ansi[1]);
  assert.equal(xterm.white, theme.ansi[7]);
  assert.equal(xterm.brightBlack, theme.ansi[8]);
  assert.equal(xterm.brightWhite, theme.ansi[15]);
});

test("a tag id gives its color, and an unknown id gives none", () => {
  assert.equal(TAGS.length, 8);
  for (const tag of TAGS) {
    assert.equal(tagColor(tag.id), tag.color);
  }
  assert.equal(tagColor("none"), undefined);
  assert.equal(tagColor(undefined), undefined);
});
