import {
    type BencodeDictionary,
    type BencodeValue,
    type DecodedTorrent,
    isBencodeDictionary,
    isBytes,
    toInfo,
    toInteger,
    toList,
    toText
} from "../models/decoded-torrent";
import { type Torrent } from "../models/torrent";
import { decodeTorrentBytes } from "./bencode-decode";
import { computeInfoHashes, type InfoHashes, parseInfoHashesFromMagnetLink } from "./info-hash";
import {
    parseNameFromDecodedTorrentData,
    parsePrivateFlagFromDecodedTorrentData,
    parseTrackersFromDecodedTorrentData,
    parseTrackersFromMagnetLink
} from "./parsers";

const V1_PIECE_HASH_BYTES = 20;
const UNNAMED_FILE = "(unnamed file)";
const BITCOMET_PADDING_PREFIX = "_____padding_file_";

export interface TorrentContentFile {
    index: number;
    path: string[];
    size: number;
}

export interface TorrentPieces {
    count: number;
    length: number;
}

export interface TorrentDetails {
    name: string;
    isMagnet: boolean;
    isPrivate: boolean;
    files: TorrentContentFile[];
    paddingFileIndexes: number[];
    totalSize: number | null;
    pieces: TorrentPieces | null;
    infoHashes: InfoHashes;
    trackers: string[];
    webSeeds: string[];
    createdAt: Date | null;
    createdBy: string | null;
    source: string | null;
    comment: string | null;
}

export async function buildTorrentDetails(torrent: Torrent): Promise<TorrentDetails> {
    if (typeof torrent.data === "string") {
        return buildDetailsFromMagnetLink(torrent.data, torrent.name);
    }
    const bytes = new Uint8Array(await torrent.data.arrayBuffer());
    return buildDetailsFromDecodedData(decodeTorrentBytes(bytes), torrent.name);
}

function buildDetailsFromMagnetLink(magnetLink: string, name: string): TorrentDetails {
    const parameters = parseMagnetParameters(magnetLink);
    return {
        name,
        isMagnet: true,
        isPrivate: false,
        files: [],
        paddingFileIndexes: [],
        totalSize: parseDeclaredSize(parameters.get("xl")),
        pieces: null,
        infoHashes: parseInfoHashesFromMagnetLink(magnetLink),
        trackers: parseTrackersFromMagnetLink(magnetLink),
        webSeeds: uniqueNonEmpty(parameters.getAll("ws")),
        createdAt: null,
        createdBy: null,
        source: null,
        comment: null
    };
}

async function buildDetailsFromDecodedData(data: DecodedTorrent, fallbackName: string): Promise<TorrentDetails> {
    const name = parseNameFromDecodedTorrentData(data) ?? fallbackName;
    const files = parseContentFiles(data, name);
    return {
        name,
        isMagnet: false,
        isPrivate: parsePrivateFlagFromDecodedTorrentData(data),
        files,
        paddingFileIndexes: parsePaddingFileIndexes(data),
        totalSize: files.reduce((total, file) => total + file.size, 0),
        pieces: parsePieces(data, files),
        infoHashes: await computeInfoHashes(data),
        trackers: parseTrackersFromDecodedTorrentData(data),
        webSeeds: uniqueNonEmpty([...toTexts(data["url-list"]), ...toTexts(data["httpseeds"])]),
        createdAt: parseCreationDate(data),
        createdBy: toText(data["created by"]) || null,
        source: toText(toInfo(data)?.["source"]) || null,
        comment: toText(data["comment"]) || null
    };
}

function parseContentFiles(data: DecodedTorrent, name: string): TorrentContentFile[] {
    const info = toInfo(data);
    if (Array.isArray(info?.files)) {
        return info.files.flatMap((file, index) => !isBencodeDictionary(file) || isPaddingFile(file) ? [] : [toContentFile(file, index)]);
    }
    const fileTree = info?.["file tree"];
    if (info?.["length"] === undefined && isBencodeDictionary(fileTree)) {
        return collectFileTree(fileTree);
    }
    return [{ index: 0, path: [name], size: toSize(info?.["length"]) }];
}

function parsePaddingFileIndexes(data: DecodedTorrent): number[] {
    return toList(toInfo(data)?.files).flatMap((file, index) => isBencodeDictionary(file) && isPaddingFile(file) ? [index] : []);
}

function toContentFile(file: BencodeDictionary, index: number): TorrentContentFile {
    const path = toTexts(file["path"]).filter(segment => segment.length > 0);
    return { index, path: path.length > 0 ? path : [UNNAMED_FILE], size: toSize(file["length"]) };
}

function isPaddingFile(file: BencodeDictionary): boolean {
    return hasPaddingAttribute(file) || (toTexts(file["path"]).at(-1)?.startsWith(BITCOMET_PADDING_PREFIX) ?? false);
}

function hasPaddingAttribute(file: BencodeDictionary): boolean {
    return toText(file["attr"])?.includes("p") ?? false;
}

function collectFileTree(root: BencodeDictionary): TorrentContentFile[] {
    const files: TorrentContentFile[] = [];
    const pending: { path: string[]; node: BencodeDictionary }[] = [{ path: [], node: root }];
    for (let current = pending.pop(); current; current = pending.pop()) {
        for (const [segment, child] of Object.entries(current.node)) {
            if (!isBencodeDictionary(child)) {
                continue;
            }
            if (segment !== "") {
                pending.push({ path: [...current.path, segment], node: child });
            } else if (current.path.length > 0 && !hasPaddingAttribute(child)) {
                files.push({ index: files.length, path: current.path, size: toSize(child["length"]) });
            }
        }
    }
    return files;
}

function parsePieces(data: DecodedTorrent, files: TorrentContentFile[]): TorrentPieces | null {
    const info = toInfo(data);
    const length = toSize(info?.["piece length"]);
    if (length === 0) {
        return null;
    }
    const pieceHashes = info?.["pieces"];
    const count = isBytes(pieceHashes)
        ? Math.floor(pieceHashes.byteLength / V1_PIECE_HASH_BYTES)
        : files.reduce((total, file) => total + Math.ceil(file.size / length), 0);
    return { count, length };
}

function parseCreationDate(data: DecodedTorrent): Date | null {
    const seconds = toInteger(data["creation date"]);
    if (seconds === null || seconds <= 0) {
        return null;
    }
    const date = new Date(seconds * 1000);
    return Number.isNaN(date.getTime()) ? null : date;
}

function parseMagnetParameters(magnetLink: string): URLSearchParams {
    try {
        return new URL(magnetLink).searchParams;
    } catch {
        return new URLSearchParams();
    }
}

function parseDeclaredSize(raw: string | null): number | null {
    return raw && /^\d+$/.test(raw) ? toSize(Number(raw)) || null : null;
}

function toSize(value: BencodeValue | undefined): number {
    const size = toInteger(value);
    return size !== null && Number.isSafeInteger(size) && size > 0 ? size : 0;
}

function toTexts(value: BencodeValue | undefined): string[] {
    const values = isBytes(value) ? [value] : toList(value);
    return values.map(toText).filter((text): text is string => text !== null);
}

function uniqueNonEmpty(values: string[]): string[] {
    return Array.from(new Set(values.filter(value => value.length > 0)));
}
