/** The color of a usage bar: grey when the percent is unknown, green, amber from 60 percent, red above 75 percent. The colors are the three lamps of the state cells. */
export function usageColor(percent: number | null): string {
  if (percent === null) {
    return "#888";
  }
  if (percent > 75) {
    return "#ff5a4f";
  }
  return percent >= 60 ? "#f2b134" : "#5fae8a";
}
