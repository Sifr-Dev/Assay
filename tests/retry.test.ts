import { describe, expect, test } from "bun:test";
import { NonRetryableError, withRetry } from "../src/retry.ts";

function sleepRecorder() {
  const delays: number[] = [];
  return {
    delays,
    sleep: async (ms: number) => {
      delays.push(ms);
    },
  };
}

describe("withRetry", () => {
  test("returns on the first success without sleeping", async () => {
    const recorder = sleepRecorder();
    const outcome = await withRetry(async () => "ok", {
      retries: 3,
      delayMs: 100,
      sleep: recorder.sleep,
    });
    expect(outcome).toEqual({ value: "ok", attempts: 1 });
    expect(recorder.delays).toEqual([]);
  });

  test("retries transient failures and reports the successful attempt", async () => {
    const recorder = sleepRecorder();
    let calls = 0;
    const outcome = await withRetry(
      async (attempt) => {
        calls += 1;
        if (attempt < 3) throw new Error(`transient ${attempt}`);
        return attempt;
      },
      { retries: 3, delayMs: 100, sleep: recorder.sleep },
    );
    expect(outcome).toEqual({ value: 3, attempts: 3 });
    expect(calls).toBe(3);
    expect(recorder.delays).toEqual([100, 200]);
  });

  test("rethrows the last error after all attempts", async () => {
    const recorder = sleepRecorder();
    let calls = 0;
    const failure = new Error("always fails");
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw failure;
        },
        { retries: 2, delayMs: 50, sleep: recorder.sleep },
      ),
    ).rejects.toBe(failure);
    expect(calls).toBe(3);
    expect(recorder.delays).toEqual([50, 100]);
  });

  test("does not retry non-retryable errors", async () => {
    const recorder = sleepRecorder();
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw new NonRetryableError("stop");
        },
        { retries: 5, delayMs: 10, sleep: recorder.sleep },
      ),
    ).rejects.toThrow("stop");
    expect(calls).toBe(1);
    expect(recorder.delays).toEqual([]);
  });

  test("honours a custom retry predicate", async () => {
    const recorder = sleepRecorder();
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw new Error("deterministic");
        },
        {
          retries: 4,
          delayMs: 10,
          sleep: recorder.sleep,
          shouldRetry: () => false,
        },
      ),
    ).rejects.toThrow("deterministic");
    expect(calls).toBe(1);
  });

  test("caps the exponential backoff and reports retries", async () => {
    const recorder = sleepRecorder();
    const events: number[] = [];
    await expect(
      withRetry(
        async () => {
          throw new Error("down");
        },
        {
          retries: 4,
          delayMs: 5000,
          maxDelayMs: 8000,
          sleep: recorder.sleep,
          onRetry: ({ attempt, delayMs }) => events.push(attempt * 10 + delayMs / 1000),
        },
      ),
    ).rejects.toThrow("down");
    expect(recorder.delays).toEqual([5000, 8000, 8000, 8000]);
    expect(events).toEqual([15, 28, 38, 48]);
  });

  test("rejects invalid retry settings", async () => {
    await expect(withRetry(async () => 1, { retries: -1, delayMs: 0 })).rejects.toThrow(
      /non-negative integer/,
    );
    await expect(withRetry(async () => 1, { retries: 1, delayMs: -5 })).rejects.toThrow(
      /non-negative number/,
    );
  });
});
