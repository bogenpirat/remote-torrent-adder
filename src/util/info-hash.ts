import bencode from "bencode";
import { type DecodedTorrent, isBytes, toInfo, toInteger } from "../models/decoded-torrent";
import { type Torrent } from "../models/torrent";
import { decodeTorrentBytes } from "./bencode-decode";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const SHA256_MULTIHASH = /^urn:btmh:1220([0-9a-f]{64})$/i;

export interface InfoHashes {
    v1: string | null;
    v2: string | null;
}

export async function computeInfoHashes(decodedTorrentData: DecodedTorrent): Promise<InfoHashes> {
    try {
        const info = toInfo(decodedTorrentData);
        const isV2 = toInteger(info?.["meta version"]) === 2;
        const isV1 = !isV2 || isBytes(info?.["pieces"]);
        const encodedInfo = encodeInfo(decodedTorrentData);
        return {
            v1: isV1 ? await digestHex("SHA-1", encodedInfo) : null,
            v2: isV2 ? await digestHex("SHA-256", encodedInfo) : null
        };
    } catch (error) {
        console.warn("Could not compute the info hashes", error);
        return { v1: null, v2: null };
    }
}

export function parseInfoHashesFromMagnetLink(magnetLink: string): InfoHashes {
    const v2Topic = parseExactTopics(magnetLink).map(exactTopic => exactTopic.match(SHA256_MULTIHASH)?.[1]).find(Boolean);
    return {
        v1: parseInfoHashFromMagnetLink(magnetLink),
        v2: v2Topic?.toLowerCase() ?? null
    };
}

export async function computeInfoHashesOfFile(torrentFile: Blob): Promise<InfoHashes> {
    return computeInfoHashes(decodeTorrentBytes(new Uint8Array(await torrentFile.arrayBuffer())));
}

export async function requireInfoHash(torrent: Torrent): Promise<string> {
    const infoHash = await computeInfoHash(torrent);
    if (infoHash === null) {
        throw new Error("The torrent's info hash could not be computed");
    }
    return infoHash;
}

export async function computeInfoHash(torrent: Torrent): Promise<string | null> {
    try {
        if (torrent.isMagnet) {
            return parseInfoHashFromMagnetLink(torrent.data as string);
        }
        const bytes = new Uint8Array(await (torrent.data as Blob).arrayBuffer());
        return await digestHex("SHA-1", encodeInfo(decodeTorrentBytes(bytes)));
    } catch (error) {
        console.warn("Could not compute the info hash", error);
        return null;
    }
}

export function parseInfoHashFromMagnetLink(magnetLink: string): string | null {
    for (const exactTopic of parseExactTopics(magnetLink)) {
        const encoded = exactTopic.match(/^urn:btih:(.+)$/i)?.[1];
        if (encoded && /^[0-9a-f]{40}$/i.test(encoded)) {
            return encoded.toLowerCase();
        }
        if (encoded && /^[A-Z2-7]{32}$/i.test(encoded)) {
            return base32ToHex(encoded.toUpperCase());
        }
    }
    return null;
}

function parseExactTopics(magnetLink: string): string[] {
    try {
        return new URL(magnetLink).searchParams.getAll("xt");
    } catch {
        return [];
    }
}

function encodeInfo(decodedTorrentData: DecodedTorrent): Uint8Array<ArrayBuffer> {
    return bencode.encode(decodedTorrentData.info as never) as Uint8Array<ArrayBuffer>;
}

async function digestHex(algorithm: "SHA-1" | "SHA-256", bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    return toHex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)));
}

function base32ToHex(encoded: string): string {
    let bits = "";
    for (const character of encoded) {
        bits += BASE32_ALPHABET.indexOf(character).toString(2).padStart(5, "0");
    }
    return (bits.match(/.{4}/g) ?? []).map(nibble => parseInt(nibble, 2).toString(16)).join("");
}

function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
