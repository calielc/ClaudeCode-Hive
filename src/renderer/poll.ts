/**
 * Loads a value now and then every `intervalMs`. While a load still runs, the next one is skipped, so a slow load never
 * piles up. Gives back the function that stops the polling. After it, no value arrives.
 */
export function startPolling<T>(
  load: () => Promise<T>,
  onValue: (value: T) => void,
  intervalMs: number,
): () => void {
  let alive = true;
  let busy = false;
  const tick = (): void => {
    if (busy) {
      return;
    }
    busy = true;
    void load()
      .then(
        (value) => {
          if (alive) {
            onValue(value);
          }
        },
        // After a failed load the last value stays, and the next turn tries again.
        () => undefined,
      )
      .finally(() => {
        busy = false;
      });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  return () => {
    alive = false;
    clearInterval(timer);
  };
}
