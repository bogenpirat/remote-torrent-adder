import { describe, it, expect } from "vitest";
import { buildFileSelection, canSelectFiles, listWantedIndexes, toClientFileIndexes } from "../../src/util/file-selection";
import { type TorrentDetails } from "../../src/util/torrent-details";
import { makeFileSelection } from "../helpers/fixtures";

const HEX_HASH = "0123456789abcdef0123456789abcdef01234567";

function makeDetails(overrides: Partial<TorrentDetails> = {}): TorrentDetails {
    return {
        name: "Some Show",
        isMagnet: false,
        isPrivate: false,
        files: [
            { index: 0, path: ["a.bin"], size: 1 },
            { index: 2, path: ["b.bin"], size: 1 },
            { index: 4, path: ["c.bin"], size: 1 },
        ],
        paddingFileIndexes: [1, 3],
        totalSize: 3,
        pieces: null,
        infoHashes: { v1: HEX_HASH, v2: null },
        trackers: [],
        webSeeds: [],
        createdAt: null,
        createdBy: null,
        source: null,
        comment: null,
        ...overrides,
    };
}

describe("canSelectFiles", () => {
    it("accepts a torrent with a v1 info hash", () => {
        expect(canSelectFiles(makeDetails())).toBe(true);
    });

    it("rejects a v2-only torrent, whose file numbering depends on the client", () => {
        expect(canSelectFiles(makeDetails({ infoHashes: { v1: null, v2: "ab" } }))).toBe(false);
    });

    it("rejects a magnet link, which has no file list", () => {
        expect(canSelectFiles(makeDetails({ isMagnet: true, files: [] }))).toBe(false);
    });
});

describe("buildFileSelection", () => {
    it("is an ordinary add when every file is wanted", () => {
        expect(buildFileSelection(makeDetails(), new Set())).toBeUndefined();
    });

    it("counts padding files and sorts the unwanted ones", () => {
        expect(buildFileSelection(makeDetails(), new Set([4, 0]))).toEqual({
            fileCount: 5,
            paddingIndexes: [1, 3],
            unwantedIndexes: [0, 4],
        });
    });
});

describe("listWantedIndexes", () => {
    it("lists everything that was not deselected", () => {
        expect(listWantedIndexes(makeFileSelection({ unwantedIndexes: [2] }))).toEqual([0, 1, 3, 4]);
    });
});

describe("toClientFileIndexes", () => {
    const selection = makeFileSelection({ unwantedIndexes: [2, 4] });

    it("keeps the torrent's numbering for a client that lists padding files", () => {
        expect(toClientFileIndexes(selection, 5)).toEqual([2, 4]);
    });

    it("renumbers for a client that hides padding files", () => {
        expect(toClientFileIndexes(selection, 3)).toEqual([1, 2]);
    });

    it("refuses to guess when the client's file count fits neither", () => {
        expect(() => toClientFileIndexes(selection, 4)).toThrow("The client lists 4 files instead of 5");
    });
});
