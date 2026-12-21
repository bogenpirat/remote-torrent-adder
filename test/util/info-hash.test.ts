import { describe, it, expect, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import bencode from "bencode";
import {
    computeInfoHash,
    computeInfoHashes,
    parseInfoHashesFromMagnetLink,
    parseInfoHashFromMagnetLink,
} from "../../src/util/info-hash";
import { makeFileTorrent, makeMagnetTorrent } from "../helpers/fixtures";

const HEX_HASH = "0123456789abcdef0123456789abcdef01234567";

describe("parseInfoHashFromMagnetLink", () => {
    it("reads a hex btih and lower-cases it", () => {
        expect(parseInfoHashFromMagnetLink(`magnet:?xt=urn:btih:${HEX_HASH.toUpperCase()}&dn=x`)).toBe(HEX_HASH);
    });

    it("converts a base32 btih to hex", () => {
        expect(parseInfoHashFromMagnetLink("magnet:?xt=urn:btih:AERUKZ4JVPG66AJDIVTYTK6N54ASGRLH")).toBe(HEX_HASH);
    });

    it("picks the btih among several exact topics", () => {
        expect(parseInfoHashFromMagnetLink(`magnet:?xt=urn:btmh:1220${"a".repeat(64)}&xt=urn:btih:${HEX_HASH}`)).toBe(HEX_HASH);
    });

    it("returns null for a v2-only magnet", () => {
        expect(parseInfoHashFromMagnetLink(`magnet:?xt=urn:btmh:1220${"a".repeat(64)}`)).toBeNull();
    });

    it("returns null for a malformed btih or link", () => {
        expect(parseInfoHashFromMagnetLink("magnet:?xt=urn:btih:abc123")).toBeNull();
        expect(parseInfoHashFromMagnetLink("not a url")).toBeNull();
    });
});

describe("parseInfoHashesFromMagnetLink", () => {
    it("reads both hashes of a hybrid magnet", () => {
        expect(parseInfoHashesFromMagnetLink(`magnet:?xt=urn:btih:${HEX_HASH}&xt=urn:btmh:1220${"A".repeat(64)}`))
            .toEqual({ v1: HEX_HASH, v2: "a".repeat(64) });
    });

    it("returns nulls for a malformed link", () => {
        expect(parseInfoHashesFromMagnetLink("not a url")).toEqual({ v1: null, v2: null });
    });
});

describe("computeInfoHashes", () => {
    vi.stubGlobal("crypto", webcrypto);

    const name = new TextEncoder().encode("file.bin");
    const v1Info = { length: 1024, name, "piece length": 16384, pieces: new Uint8Array(20) };
    const v2Info = { "file tree": {}, "meta version": 2, name, "piece length": 16384 };
    const digest = (algorithm: string, info: object) => createHash(algorithm).update(bencode.encode(info)).digest("hex");

    it("computes only the v1 hash of a v1 torrent", async () => {
        expect(await computeInfoHashes({ info: v1Info })).toEqual({ v1: digest("sha1", v1Info), v2: null });
    });

    it("computes only the v2 hash of a v2 torrent", async () => {
        expect(await computeInfoHashes({ info: v2Info })).toEqual({ v1: null, v2: digest("sha256", v2Info) });
    });

    it("computes both hashes of a hybrid torrent", async () => {
        const info = { ...v2Info, pieces: new Uint8Array(20) };
        expect(await computeInfoHashes({ info })).toEqual({ v1: digest("sha1", info), v2: digest("sha256", info) });
    });
});

describe("computeInfoHash", () => {
    vi.stubGlobal("crypto", webcrypto);

    it("hashes the bencoded info dictionary of a .torrent file", async () => {
        const info = { length: 1024, name: "file.bin", "piece length": 16384, pieces: new Uint8Array(20) };
        const bytes = bencode.encode({ announce: "http://tracker.invalid/announce", info }) as Uint8Array<ArrayBuffer>;
        const expected = createHash("sha1").update(bencode.encode(info)).digest("hex");

        const torrent = makeFileTorrent({ data: new Blob([bytes], { type: "application/x-bittorrent" }) });

        expect(await computeInfoHash(torrent)).toBe(expected);
    });

    it("reads the hash of a magnet link", async () => {
        expect(await computeInfoHash(makeMagnetTorrent({ data: `magnet:?xt=urn:btih:${HEX_HASH}` }))).toBe(HEX_HASH);
    });

    it("returns null when the file is not a torrent", async () => {
        const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect(await computeInfoHash(makeFileTorrent())).toBeNull();
        expect(consoleWarn).toHaveBeenCalledWith("Could not compute the info hash", expect.any(Error));
    });
});
