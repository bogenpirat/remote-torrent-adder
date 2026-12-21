import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { pollFor } from "../../src/util/poll";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("pollFor", () => {
    it("returns the first result without waiting", async () => {
        await expect(pollFor("a result", () => Promise.resolve("ready"))).resolves.toBe("ready");
        expect(vi.getTimerCount()).toBe(0);
    });

    it("tries again after an empty result and after an error", async () => {
        const attempt = vi.fn()
            .mockResolvedValueOnce(null)
            .mockRejectedValueOnce(new Error("not there yet"))
            .mockResolvedValueOnce("ready");

        const result = pollFor("a result", attempt);
        await vi.runAllTimersAsync();

        await expect(result).resolves.toBe("ready");
        expect(attempt).toHaveBeenCalledTimes(3);
    });

    it("gives up eventually and keeps the last error as the cause", async () => {
        const failure = new Error("not there yet");
        const outcome = pollFor("a result", () => Promise.reject(failure)).catch((error: unknown) => error);
        await vi.runAllTimersAsync();

        const error = await outcome as Error;
        expect(error.message).toBe("Timed out waiting for a result");
        expect(error.cause).toBe(failure);
    });
});
