import type { MenuItemConstructorOptions, NativeImage } from "electron";
import type { MenuEntry } from "../shared/types";

const DOT_SIZE = 16;
/** The scale factors of common displays. The system picks the picture that fits, so the dot stays sharp. */
const SCALES = [1, 1.25, 1.5, 2, 3];
const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** The part of `nativeImage` that draws a dot. */
interface ImageFactory {
  createEmpty(): NativeImage;
}

/** The corners of the tick, as shares of the size of the picture. */
const TICK = [
  [0.3, 0.52],
  [0.44, 0.66],
  [0.7, 0.36],
] as const;

/** The distance from a point to the line between two points. */
function distanceToLine(
  x: number,
  y: number,
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
): number {
  const share =
    ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
    ((bx - ax) ** 2 + (by - ay) ** 2);
  const at = Math.min(1, Math.max(0, share));
  return Math.hypot(x - ax - at * (bx - ax), y - ay - at * (by - ay));
}

/**
 * The pixels of a round dot, in the order that Electron expects: blue, green, red, alpha, with the colors already
 * multiplied by the alpha. The edge is soft. Gives back undefined when the color is not of the form #rrggbb.
 * A marked dot is larger and has a tick, white on a dark color and black on a light one.
 */
export function dotPixels(
  color: string,
  size: number,
  marked = false,
): Buffer | undefined {
  const match = HEX.exec(color);
  if (!match) {
    return undefined;
  }
  const [red, green, blue] = match
    .slice(1)
    .map((part) => Number.parseInt(part, 16)) as [number, number, number];
  const pixels = Buffer.alloc(size * size * 4);
  const center = size / 2;
  const radius = size * (marked ? 0.46 : 0.375);
  const tick = red * 0.299 + green * 0.587 + blue * 0.114 > 170 ? 0 : 255;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x + 0.5 - center, y + 0.5 - center);
      const alpha = Math.min(1, Math.max(0, radius + 0.5 - distance));
      const at = (y * size + x) * 4;
      const point = [(x + 0.5) / size, (y + 0.5) / size] as const;
      const toTick = marked
        ? size *
          Math.min(
            distanceToLine(...point, TICK[0], TICK[1]),
            distanceToLine(...point, TICK[1], TICK[2]),
          )
        : size;
      const ink = Math.min(1, Math.max(0, size * 0.055 + 0.5 - toTick));
      const mix = (part: number): number =>
        Math.round((part * (1 - ink) + tick * ink) * alpha);
      pixels[at] = mix(blue);
      pixels[at + 1] = mix(green);
      pixels[at + 2] = mix(red);
      pixels[at + 3] = Math.round(255 * alpha);
    }
  }
  return pixels;
}

/** A menu icon with a dot in the given color, for all common scale factors. */
export function dotIcon(
  images: ImageFactory,
  color: string,
  marked = false,
): NativeImage | undefined {
  const icon = images.createEmpty();
  for (const scaleFactor of SCALES) {
    const size = DOT_SIZE * scaleFactor;
    const buffer = dotPixels(color, size, marked);
    if (!buffer) {
      return undefined;
    }
    icon.addRepresentation({ scaleFactor, width: size, height: size, buffer });
  }
  return icon;
}

/** Turns the entries of the page into a template for a menu of the system. `pick` gets the action of a click. */
export function menuTemplate(
  entries: MenuEntry[],
  pick: (action: string) => void,
  icon: (color: string, marked?: boolean) => NativeImage | undefined,
): MenuItemConstructorOptions[] {
  return entries.map((entry) => {
    if ("separator" in entry) {
      return { type: "separator" };
    }
    const { action } = entry;
    const image = entry.color ? icon(entry.color, entry.marked) : undefined;
    return {
      label: entry.label,
      ...(entry.items
        ? { submenu: menuTemplate(entry.items, pick, icon) }
        : {}),
      ...(entry.checked === undefined
        ? {}
        : { type: "checkbox" as const, checked: entry.checked }),
      ...(image ? { icon: image } : {}),
      ...(entry.hint ? { toolTip: entry.hint } : {}),
      // An entry without an action and without a submenu is a note.
      enabled: Boolean(action || entry.items),
      ...(action ? { click: () => pick(action) } : {}),
    };
  });
}
