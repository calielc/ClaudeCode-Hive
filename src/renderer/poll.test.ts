import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startPolling } from "./poll.ts";

/** Lets the promise callbacks run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a slow load is not started again, and a stop drops its value", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  const loads: ((value: number) => void)[] = [];
  const values: number[] = [];
  const stop = startPolling(
    () => new Promise<number>((resolve) => loads.push(resolve)),
    (value) => values.push(value),
    1000,
  );
  mock.timers.tick(5000);
  assert.equal(loads.length, 1);

  loads[0]?.(1);
  await settle();
  mock.timers.tick(1000);
  assert.equal(loads.length, 2);
  assert.deepEqual(values, [1]);

  stop();
  loads[1]?.(2);
  await settle();
  mock.timers.tick(5000);
  assert.equal(loads.length, 2);
  assert.deepEqual(values, [1]);
  mock.timers.reset();
});
