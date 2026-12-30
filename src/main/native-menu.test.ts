import assert from "node:assert/strict";
import { test } from "node:test";
import type { MenuItemConstructorOptions, NativeImage } from "electron";
import { dotIcon, dotPixels, menuTemplate } from "./native-menu.ts";

test("a dot is solid in the middle and clear in the corner", () => {
  const pixels = dotPixels("#102030", 16);
  assert.ok(pixels);
  assert.equal(pixels.length, 16 * 16 * 4);
  const middle = (8 * 16 + 8) * 4;
  // Blue comes first, and the alpha comes last.
  assert.deepEqual(
    [...pixels.subarray(middle, middle + 4)],
    [0x30, 0x20, 0x10, 255],
  );
  assert.deepEqual([...pixels.subarray(0, 4)], [0, 0, 0, 0]);
  assert.equal(dotPixels("red", 16), undefined);
});

test("a marked dot has a tick that stands out from its color", () => {
  // The bend of the tick, in a picture of 48 pixels.
  const bend = (Math.floor(0.66 * 48) * 48 + Math.floor(0.44 * 48)) * 4;
  const ink = (color: string, marked: boolean) =>
    dotPixels(color, 48, marked)?.[bend];
  assert.equal(ink("#4d8c10", true), 255);
  assert.equal(ink("#f2cc40", true), 0);
  assert.equal(ink("#4d8c10", false), 0x10);
});

test("an icon has whole pixel sizes for each scale, and none for a wrong color", () => {
  const added: { width?: number; buffer?: Buffer }[] = [];
  const images = {
    createEmpty: () =>
      ({
        addRepresentation: (item: { width?: number; buffer?: Buffer }) =>
          added.push(item),
      }) as unknown as NativeImage,
  };
  assert.ok(dotIcon(images, "#ffffff"));
  assert.deepEqual(
    added.map((item) => item.width),
    [16, 20, 24, 32, 48],
  );
  for (const item of added) {
    assert.equal(item.buffer?.length, (item.width ?? 0) ** 2 * 4);
  }
  assert.equal(dotIcon(images, "url(x)"), undefined);
});

test("the entries become a template, and a click gives the action", () => {
  // Arrange
  const picked: string[] = [];
  const image = {} as NativeImage;

  // Act
  const template = menuTemplate(
    [
      { label: "Rename…", action: "rename" },
      { separator: true },
      {
        label: "Color",
        items: [
          {
            label: "Red",
            action: "color:red",
            color: "#ff0000",
            marked: true,
          },
        ],
      },
      { label: "A note" },
      { label: "Recap", action: "command:recap", hint: "Sums up" },
      { label: "Opus", action: "command:model:opus", checked: true },
    ],
    (action) => picked.push(action),
    () => image,
  );

  // Assert
  assert.deepEqual(
    template.map((item) => item.label ?? item.type),
    ["Rename…", "separator", "Color", "A note", "Recap", "Opus"],
  );
  assert.deepEqual(
    template.map((item) => item.enabled),
    [true, undefined, true, false, true, true],
  );
  const colors = template[2];
  assert.ok(colors);
  const [red] = colors.submenu as MenuItemConstructorOptions[];
  // A checkbox would add an empty column before the dots.
  assert.equal(red?.type, undefined);
  assert.equal(red?.icon, image);
  assert.equal(template[5]?.type, "checkbox");
  assert.equal(template[5]?.checked, true);
  assert.equal(template[4]?.toolTip, "Sums up");
  assert.ok(red?.click);
  (red.click as unknown as () => void)();
  assert.deepEqual(picked, ["color:red"]);
});
