import { describe, it, expect, vi } from "vitest";
import { webcrypto } from "node:crypto";
import bencode from "bencode";
import { buildTorrentDetails } from "../../src/util/torrent-details";
import { makeFileTorrent, makeMagnetTorrent } from "../helpers/fixtures";

const HEX_HASH = "0123456789abcdef0123456789abcdef01234567";

vi.stubGlobal("crypto", webcrypto);

function detailsOf(data: Record<string, unknown>) {
    const bytes = bencode.encode(data) as Uint8Array<ArrayBuffer>;
    return buildTorrentDetails(makeFileTorrent({ data: new Blob([bytes]), name: "fallback.torrent" }));
}

describe("buildTorrentDetails for a .torrent file", () => {
    it("lists every file with its path and size", async () => {
        const details = await detailsOf({
            info: {
                name: "Show",
                "piece length": 16384,
                pieces: new Uint8Array(60),
                files: [
                    { length: 3000, path: ["Season 1", "e01.mkv"] },
                    { length: 20, path: ["readme.txt"] },
                ],
            },
        });

        expect(details.name).toBe("Show");
        expect(details.files).toEqual([
            { index: 0, path: ["Season 1", "e01.mkv"], size: 3000 },
            { index: 1, path: ["readme.txt"], size: 20 },
        ]);
        expect(details.totalSize).toBe(3020);
        expect(details.pieces).toEqual({ count: 3, length: 16384 });
        expect(details.infoHashes.v1).toMatch(/^[0-9a-f]{40}$/);
        expect(details.infoHashes.v2).toBeNull();
    });

    it("treats a single-file torrent as one file named after the torrent", async () => {
        const details = await detailsOf({ info: { name: "ubuntu.iso", length: 5000 } });

        expect(details.files).toEqual([{ index: 0, path: ["ubuntu.iso"], size: 5000 }]);
        expect(details.pieces).toBeNull();
    });

    it("reads the metadata around the content", async () => {
        const details = await detailsOf({
            announce: "http://tracker.one/announce",
            "url-list": ["http://seed.one/", "http://seed.one/", ""],
            httpseeds: ["http://seed.two/"],
            "creation date": 1700000000,
            "created by": "mktorrent",
            comment: "hello",
            info: { name: "x", length: 1, private: 1, source: "TRK" },
        });

        expect(details).toMatchObject({
            isPrivate: true,
            trackers: ["http://tracker.one/announce"],
            webSeeds: ["http://seed.one/", "http://seed.two/"],
            createdBy: "mktorrent",
            comment: "hello",
            source: "TRK",
        });
        expect(details.createdAt).toEqual(new Date(1700000000 * 1000));
    });

    it("accepts a single web seed that is not wrapped in a list", async () => {
        const details = await detailsOf({ "url-list": "http://seed.one/", info: { name: "x", length: 1 } });
        expect(details.webSeeds).toEqual(["http://seed.one/"]);
    });

    it("walks the file tree of a v2 torrent", async () => {
        const details = await detailsOf({
            info: {
                name: "Album",
                "meta version": 2,
                "piece length": 1000,
                "file tree": {
                    CD1: { "01.flac": { "": { length: 2500 } } },
                    "cover.jpg": { "": { length: 10 } },
                },
            },
        });

        expect(details.files).toHaveLength(2);
        expect(details.files).toContainEqual(expect.objectContaining({ path: ["CD1", "01.flac"], size: 2500 }));
        expect(details.files).toContainEqual(expect.objectContaining({ path: ["cover.jpg"], size: 10 }));
        expect(details.pieces).toEqual({ count: 4, length: 1000 });
        expect(details.infoHashes.v1).toBeNull();
        expect(details.infoHashes.v2).toMatch(/^[0-9a-f]{64}$/);
    });

    it("leaves padding files out of the content but keeps every file's position in the torrent", async () => {
        const details = await detailsOf({
            info: {
                name: "Hybrid",
                files: [
                    { length: 100, path: ["a.bin"] },
                    { attr: "p", length: 900, path: [".pad", "900"] },
                    { length: 50, path: ["_____padding_file_0_if you see this file"] },
                    { length: 7, path: ["b.bin"] },
                ],
            },
        });

        expect(details.files).toEqual([
            { index: 0, path: ["a.bin"], size: 100 },
            { index: 3, path: ["b.bin"], size: 7 },
        ]);
        expect(details.paddingFileIndexes).toEqual([1, 2]);
        expect(details.totalSize).toBe(107);
    });

    it("survives malformed entries", async () => {
        const details = await detailsOf({
            "creation date": "yesterday",
            info: {
                files: [{ length: -5, path: [] }, { path: ["", "b.nfo"] }, "nope", { length: "big", path: ["c"] }],
            },
        });

        expect(details.name).toBe("fallback.torrent");
        expect(details.files).toEqual([
            { index: 0, path: ["(unnamed file)"], size: 0 },
            { index: 1, path: ["b.nfo"], size: 0 },
            { index: 3, path: ["c"], size: 0 },
        ]);
        expect(details.createdAt).toBeNull();
    });

    it("rejects data that is not a torrent", async () => {
        await expect(buildTorrentDetails(makeFileTorrent())).rejects.toThrow();
    });
});

describe("buildTorrentDetails for a magnet link", () => {
    it("reads what the link declares", async () => {
        const link = `magnet:?xt=urn:btih:${HEX_HASH}&dn=Cool&xl=2048&tr=udp%3A%2F%2Ft.one%3A80&ws=http%3A%2F%2Fseed.one%2F`;

        expect(await buildTorrentDetails(makeMagnetTorrent({ data: link, name: "Cool" }))).toMatchObject({
            name: "Cool",
            isMagnet: true,
            files: [],
            totalSize: 2048,
            infoHashes: { v1: HEX_HASH, v2: null },
            trackers: ["udp://t.one:80"],
            webSeeds: ["http://seed.one/"],
        });
    });

    it.each(["", "&xl=", "&xl=0", "&xl=-1", "&xl=abc"])("reports no size for %j", async suffix => {
        const details = await buildTorrentDetails(makeMagnetTorrent({ data: `magnet:?xt=urn:btih:${HEX_HASH}${suffix}` }));
        expect(details.totalSize).toBeNull();
    });
});
