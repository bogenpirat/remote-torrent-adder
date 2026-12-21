import bencode from "bencode";
import { Buffer } from "node:buffer";
import { Client } from "../../src/models/clients";
import { type Torrent, type TorrentFileSelection } from "../../src/models/torrent";
import { type WebUISettings } from "../../src/models/webui";
import { getDefaultSettings } from "../../src/util/settings-defaults";
import { serializeSettings } from "../../src/util/serializer";
import { SETTINGS_KEY } from "../../src/util/settings";

/**
 * Writes the given WebUIs into the mocked chrome.storage.local, so code that
 * resolves clients lazily (context menu clicks, auth challenges, the action
 * icon) sees them without any listener having been handed a WebUI up front.
 */
export function seedWebUISettings(webuiSettings: WebUISettings[]): void {
    const settings = getDefaultSettings();
    settings.webuiSettings = webuiSettings;
    (chrome as any).__storage[SETTINGS_KEY] = serializeSettings(settings);
}

const WEBUI_SCALAR_DEFAULTS = {
    id: "webui-1",
    client: Client.QBittorrentWebUI,
    name: "My Client",
    host: "example.com",
    port: 8080,
    secure: false,
    relativePath: null,
    username: "user",
    password: "pass",
    showPerTorrentConfigSelector: false,
    defaultLabel: null,
    defaultDir: null,
    addPaused: false,
} satisfies Partial<WebUISettings>;

/**
 * Produces a WebUISettings object with sensible defaults that individual tests
 * can selectively override.
 */
export function makeWebUISettings(overrides: Partial<WebUISettings> = {}): WebUISettings {
    return {
        ...WEBUI_SCALAR_DEFAULTS,
        labels: [],
        dirs: [],
        autoLabelDirSettings: [],
        clientSpecificSettings: {},
        ...overrides,
    };
}

export function makeMagnetTorrent(overrides: Partial<Torrent> = {}): Torrent {
    return {
        data: "magnet:?xt=urn:btih:abc123&dn=Cool+Torrent",
        name: "Cool Torrent",
        declaredName: "Cool Torrent",
        isMagnet: true,
        ...overrides,
    };
}

export function makeFileTorrent(overrides: Partial<Torrent> = {}): Torrent {
    return {
        data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "application/x-bittorrent" }),
        name: "file.torrent",
        isMagnet: false,
        ...overrides,
    };
}

export const PARTIAL_TORRENT_HASH = "4228bb5eeb28cea86d1583962f3cef8032f2f462";

export function makePartialTorrent(): Torrent {
    const files = [
        { length: 1, path: ["a.bin"] },
        { attr: "p", length: 9, path: [".pad", "9"] },
        { length: 1, path: ["b.bin"] },
        { attr: "p", length: 9, path: [".pad", "9"] },
        { length: 1, path: ["c.bin"] },
    ];
    const bytes = bencode.encode({ info: { name: "Partial", files } }) as Uint8Array<ArrayBuffer>;
    return makeFileTorrent({ data: new Blob([bytes]), name: "Partial" });
}

export function makeFileSelection(overrides: Partial<TorrentFileSelection> = {}): TorrentFileSelection {
    return { fileCount: 5, paddingIndexes: [1, 3], unwantedIndexes: [2], ...overrides };
}

/**
 * Builds a real bencoded .torrent payload as an ascii string, matching what
 * `downloadTorrent` decodes after reading the response body.
 */
export function buildBencodedTorrent(data: Record<string, unknown>): string {
    const encoded = bencode.encode(data);
    return Buffer.from(encoded).toString("ascii");
}
