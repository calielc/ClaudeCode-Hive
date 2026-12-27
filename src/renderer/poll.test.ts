import assert from "node:assert/strict";
import { test } from "node:test";
import { startPolling } from "./poll.ts";

/** Lets the promise callbacks run. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

test("a slow load is not started again, and a stop drops its value", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const loads: ((value: number) => void)[] = [];
  const values: number[] = [];
  const stop = startPolling(
    () => new Promise<number>((resolve) => loads.push(resolve)),
    (value) => values.push(value),
    1000,
  );
  t.mock.timers.tick(5000);
  assert.equal(loads.length, 1);

  loads[0]?.(1);
  await settle();
  t.mock.timers.tick(1000);
  assert.equal(loads.length, 2);
  assert.deepEqual(values, [1]);

  stop();
  loads[1]?.(2);
  await settle();
  t.mock.timers.tick(5000);
  assert.equal(loads.length, 2);
  assert.deepEqual(values, [1]);
});

test("a load that fails does not end the polling", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let loads = 0;
  const values: number[] = [];
  const stop = startPolling(
    () => {
      loads += 1;
      return loads === 1 ? Promise.reject(new Error("no")) : Promise.resolve(2);
    },
    (value) => values.push(value),
    1000,
  );
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(values, [2]);
  stop();
});
