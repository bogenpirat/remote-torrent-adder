import { describe, it, expect } from "vitest";
import { formatBytes, formatCount } from "../../src/util/format";

const localized = (value: number) => value.toLocaleString();

describe("formatBytes", () => {
    it.each([
        [0, `${localized(0)} B`],
        [1023, `${localized(1023)} B`],
        [1024, `${localized(1)} KiB`],
        [1536, `${localized(1.5)} KiB`],
        [15.25 * 1024 ** 2, `${localized(15.3)} MiB`],
        [700.4 * 1024 ** 2, `${localized(700)} MiB`],
        [4.37 * 1024 ** 3, `${localized(4.37)} GiB`],
    ])("formats %d bytes", (bytes, expected) => {
        expect(formatBytes(bytes)).toBe(expected);
    });

    it("moves to the next unit instead of rounding up to 1024", () => {
        expect(formatBytes(1024 ** 2 - 1)).toBe(`${localized(1)} MiB`);
    });

    it("stays in the largest unit for absurd sizes", () => {
        expect(formatBytes(Number.MAX_SAFE_INTEGER)).toBe(`${localized(8)} PiB`);
    });
});

describe("formatCount", () => {
    it("uses the singular only for one", () => {
        expect(formatCount(0, "file")).toBe("0 files");
        expect(formatCount(1, "file")).toBe("1 file");
        expect(formatCount(2, "file")).toBe("2 files");
    });
});
