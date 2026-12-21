import { describe, it, expect } from "vitest";
import { categorizeFile, summarizeCategories } from "../../src/util/file-types";

describe("categorizeFile", () => {
    it.each([
        ["movie.MKV", "video"],
        ["song.flac", "audio"],
        ["cover.jpg", "images"],
        ["movie.en.srt", "documents"],
        ["ubuntu.iso", "archives"],
        ["release.r01", "archives"],
        ["release.001", "archives"],
        ["movie.mkv.exe", "programs"],
        ["README", "other"],
        ["trailing.", "other"],
        ["", "other"],
        ["odd.constructor", "other"],
    ])("puts %j into %s", (fileName, category) => {
        expect(categorizeFile(fileName)).toBe(category);
    });
});

describe("summarizeCategories", () => {
    it("sums each category in a fixed order, regardless of size", () => {
        const shares = summarizeCategories([
            { index: 0, path: ["cover.jpg"], size: 900 },
            { index: 0, path: ["a", "one.mkv"], size: 10 },
            { index: 0, path: ["a", "two.mkv"], size: 20 },
        ]);

        expect(shares).toEqual([
            { category: "video", size: 30, fileCount: 2 },
            { category: "images", size: 900, fileCount: 1 },
        ]);
    });

    it("returns nothing for a torrent without files", () => {
        expect(summarizeCategories([])).toEqual([]);
    });
});
