import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { webcrypto } from "node:crypto";
import { Client, WebUIFactory } from "../../src/models/clients";
import { type TorrentUploadConfig } from "../../src/models/torrent";
import { type WebUISettings } from "../../src/models/webui";
import { callArgs } from "../helpers/assert";
import { mockResponse, queueFetch } from "../helpers/fetch-mock";
import { makeFileSelection, makePartialTorrent, makeWebUISettings, PARTIAL_TORRENT_HASH } from "../helpers/fixtures";

const HASH = PARTIAL_TORRENT_HASH;
const HASH_UPPER = HASH.toUpperCase();
const DESELECT_B: TorrentUploadConfig = { fileSelection: makeFileSelection({ unwantedIndexes: [2] }) };

vi.stubGlobal("crypto", webcrypto);

const ok = (json: unknown = {}) => mockResponse({ json });
const text = (body: string) => mockResponse({ body });
const failure = (status: number, body: string) => mockResponse({ status, body });

function add(client: Client, config: TorrentUploadConfig = DESELECT_B, settings: Partial<WebUISettings> = {}) {
    const webUi = WebUIFactory.createWebUI(makeWebUISettings({ client, host: "h", port: 1, ...settings }))!;
    return webUi.sendTorrent(makePartialTorrent(), config);
}

function requests(fetch: ReturnType<typeof vi.fn>): string[] {
    return fetch.mock.calls.map(([url, options]) => `${options?.method ?? "GET"} ${String(url).replace("http://h:1", "")}`);
}

async function settle<T>(pending: Promise<T>): Promise<T> {
    let isSettled = false;
    void pending.finally(() => {
        isSettled = true;
    });
    while (!isSettled) {
        await vi.advanceTimersByTimeAsync(500);
        await new Promise(resolve => setImmediate(resolve));
    }
    return pending;
}

const jsonBody = (fetch: ReturnType<typeof vi.fn>, call: number) => JSON.parse(callArgs(fetch, call)[1].body as string);
const formBody = (fetch: ReturnType<typeof vi.fn>, call: number) =>
    Object.fromEntries(new URLSearchParams(callArgs(fetch, call)[1].body.toString()));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("which clients support a partial add", () => {
    const UNSUPPORTED = [Client.ElementumWebUI, Client.TixatiWebUI, Client.TTorrentWebUI];

    it.each(Object.values(Client))("%s", client => {
        const webUi = WebUIFactory.createWebUI(makeWebUISettings({ client }))!;
        expect(webUi.isPartialAddSupported).toBe(!UNSUPPORTED.includes(client));
    });
});

describe("clients that take the selection along with the torrent", () => {
    it("Transmission sends files-unwanted", async () => {
        const fetch = queueFetch(
            mockResponse({ status: 409, headers: { "X-Transmission-Session-Id": "s" } }),
            ok({ result: "success", arguments: { "torrent-added": { hashString: HASH } } }),
        );

        expect((await add(Client.TransmissionWebUI)).success).toBe(true);
        expect(jsonBody(fetch, 1).arguments["files-unwanted"]).toEqual([2]);
    });

    it("BiglyBT sends files-unwanted over RPC and still honours paused", async () => {
        const fetch = queueFetch(ok(), ok({ result: "success", arguments: { "torrent-added": { hashString: HASH } } }));

        expect((await add(Client.BiglyBTWebUI, { ...DESELECT_B, addPaused: true })).success).toBe(true);
        expect(requests(fetch)).toEqual(["GET /transmission/rpc", "POST /transmission/rpc"]);
        expect(jsonBody(fetch, 1)).toEqual({
            method: "torrent-add",
            arguments: { paused: true, metainfo: expect.any(String), "files-unwanted": [2] },
        });
    });

    it.each([Client.TransmissionWebUI, Client.BiglyBTWebUI])("%s reports that an existing torrent was left alone", async client => {
        queueFetch(
            mockResponse({ status: 409, headers: { "X-Transmission-Session-Id": "s" } }),
            ok({ result: "success", arguments: { "torrent-duplicate": { hashString: HASH } } }),
        );

        const result = await add(client);
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toContain("already in");
    });

    it("Deluge gets one priority per file, padding included", async () => {
        const fetch = queueFetch(ok({ result: true }), ok({ success: true, files: ["/tmp/x"] }), ok({ result: [[true, HASH]] }));

        expect((await add(Client.DelugeWebUI)).success).toBe(true);
        expect(jsonBody(fetch, 2).params[0][0].options.file_priorities).toEqual([4, 4, 0, 4, 4]);
    });

    it("rqbit gets the wanted files", async () => {
        const files = [true, true, false, true, true].map(included => ({ included }));
        const fetch = queueFetch(ok({ id: 1, details: { files } }));

        expect((await add(Client.RqbitWebUI)).success).toBe(true);
        expect(new URL(callArgs(fetch, 0)[0]).searchParams.get("only_files")).toBe("0,1,3,4");
    });

    it("rqbit reports that an existing torrent was left alone", async () => {
        queueFetch(ok({ id: 1, details: { files: [true, true, true, true, true].map(included => ({ included })) } }));

        const result = await add(Client.RqbitWebUI);
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toContain("already in rqbit");
    });
});

describe("qBittorrent", () => {
    const threeFiles = [{ index: 0 }, { index: 1 }, { index: 2 }];
    const added = () => [text("Ok."), text("Ok."), ok([{ hash: HASH }]), ok(threeFiles)];

    it("adds stopped, skips the file by qBittorrent's own numbering, then starts", async () => {
        const fetch = queueFetch(...added(), text(""));

        expect((await add(Client.QBittorrentWebUI)).success).toBe(true);
        expect((callArgs(fetch, 1)[1].body as FormData).get("stopped")).toBe("true");
        expect(requests(fetch).slice(2)).toEqual([
            `GET /api/v2/torrents/info?hashes=${HASH}`,
            `GET /api/v2/torrents/files?hash=${HASH}`,
            "POST /api/v2/torrents/filePrio",
            "POST /api/v2/torrents/start",
        ]);
        expect(formBody(fetch, 4)).toEqual({ hash: HASH, id: "1", priority: "0" });
        expect(formBody(fetch, 5)).toEqual({ hashes: HASH });
    });

    it("waits until the torrent shows up", async () => {
        const fetch = queueFetch(text("Ok."), text("Ok."), ok([]), ok([{ hash: HASH }]), ok(threeFiles), text(""));

        const result = await settle(add(Client.QBittorrentWebUI));

        expect(result.success).toBe(true);
        expect(requests(fetch).at(-1)).toBe("POST /api/v2/torrents/start");
    });

    it("leaves the torrent stopped when it should be added paused", async () => {
        const fetch = queueFetch(...added(), text(""));

        expect((await add(Client.QBittorrentWebUI, { ...DESELECT_B, addPaused: true })).success).toBe(true);
        expect(requests(fetch).at(-1)).toBe("POST /api/v2/torrents/filePrio");
    });

    it("force-starts only after the files were chosen", async () => {
        const fetch = queueFetch(...added(), text(""));

        await add(Client.QBittorrentWebUI, { ...DESELECT_B, clientSpecificSettings: { forceStart: true } });
        expect((callArgs(fetch, 1)[1].body as FormData).has("forced")).toBe(false);
        expect(requests(fetch).at(-1)).toBe("POST /api/v2/torrents/setForceStart");
        expect(formBody(fetch, 5)).toEqual({ hashes: HASH, value: "true" });
    });

    it("does not start the torrent when choosing the files fails", async () => {
        const fetch = queueFetch(...added(), failure(409, "File ID is not valid"));

        const result = await add(Client.QBittorrentWebUI);
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toBe(
            "The torrent was added, but its files could not be selected, so it was left stopped: HTTP error 409 File ID is not valid",
        );
        expect(requests(fetch)).not.toContain("POST /api/v2/torrents/start");
    });

    it("touches nothing else when the add itself is refused", async () => {
        const fetch = queueFetch(text("Ok."), text("Fails."));

        expect((await add(Client.QBittorrentWebUI)).success).toBe(false);
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});

describe("ruTorrent", () => {
    it("adds stopped, skips the files, then starts", async () => {
        const fetch = queueFetch(text("addTorrentSuccess"), ok([["a.bin"]]), ok([]), ok([]));

        expect((await add(Client.RuTorrentWebUI, { fileSelection: makeFileSelection({ unwantedIndexes: [2, 4] }) })).success).toBe(true);
        expect(callArgs(fetch, 0)[0]).toContain("torrents_start_stopped=1");
        expect(fetch.mock.calls.slice(1).map(([, options]) => options.body)).toEqual([
            `mode=fls&hash=${HASH_UPPER}`,
            `mode=setprio&hash=${HASH_UPPER}&s=0&v=2&v=4`,
            `mode=start&hash=${HASH_UPPER}`,
        ]);
    });

    it("does not start a torrent that should be added paused", async () => {
        const fetch = queueFetch(text("addTorrentSuccess"), ok([["a.bin"]]), ok([]));

        await add(Client.RuTorrentWebUI, { ...DESELECT_B, addPaused: true });
        expect(fetch).toHaveBeenCalledTimes(3);
    });
});

describe("flood", () => {
    const contentsPath = `/api/torrents/${HASH_UPPER}/contents`;

    it("adds stopped, skips the files, then starts", async () => {
        const fetch = queueFetch(ok({ success: true }), ok([HASH]), ok([{}, {}, {}, {}, {}]), ok());

        expect((await add(Client.FloodWebUI)).success).toBe(true);
        expect(jsonBody(fetch, 1).start).toBe(false);
        expect(requests(fetch).slice(2)).toEqual([`GET ${contentsPath}`, `PATCH ${contentsPath}`, "POST /api/torrents/start"]);
        expect(jsonBody(fetch, 3)).toEqual({ indices: [2], priority: 0 });
        expect(jsonBody(fetch, 4)).toEqual({ hashes: [HASH_UPPER] });
    });

    it("does not start a torrent that should be added paused", async () => {
        const fetch = queueFetch(ok({ success: true }), ok([HASH]), ok([{}, {}, {}, {}, {}]), ok());

        await add(Client.FloodWebUI, { ...DESELECT_B, addPaused: true });
        expect(requests(fetch).at(-1)).toBe(`PATCH ${contentsPath}`);
    });
});

describe("Porla", () => {
    it("sets the priorities on the torrent it just added", async () => {
        const fetch = queueFetch(ok({ result: { token: "t" } }), ok({ result: { info_hash: [HASH, null] } }), ok({ result: null }));

        expect((await add(Client.PorlaWebUI)).success).toBe(true);
        expect(jsonBody(fetch, 2)).toMatchObject({
            method: "torrents.files.prioritize",
            params: { info_hash: [HASH, null], priorities: [{ index: 2, priority: 0 }] },
        });
    });

    it("says that everything is being downloaded when the priorities are refused", async () => {
        queueFetch(ok({ result: { token: "t" } }), ok({ result: { info_hash: [HASH, null] } }), ok({ error: { message: "Method not found" } }));

        const result = await add(Client.PorlaWebUI);
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toBe(
            "The torrent was added, but its files could not be selected, so all of them are being downloaded: Method not found",
        );
    });

    it("pauses before setting the priorities, and says that it was left paused when they are refused", async () => {
        const fetch = queueFetch(
            ok({ result: { token: "t" } }),
            ok({ result: { info_hash: [HASH, null] } }),
            ok({ result: null }),
            ok({ error: { message: "Method not found" } }),
        );

        const result = await add(Client.PorlaWebUI, { ...DESELECT_B, addPaused: true });
        expect(jsonBody(fetch, 2)).toMatchObject({ method: "torrents.pause", params: { info_hash: [HASH, null] } });
        expect(jsonBody(fetch, 3)).toMatchObject({ method: "torrents.files.prioritize" });
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toBe(
            "The torrent was added, but its files could not be selected, so it was left paused: Method not found",
        );
    });
});

describe("QNAP Download Station", () => {
    const fileList = ok({ error: 0, data: [{ files: [{ no: 0 }, { no: 1 }, { no: 2 }] }] });

    it("skips each unwanted file by the number the NAS gave it", async () => {
        const fetch = queueFetch(ok({ sid: "sid" }), ok({ error: 0 }), ok({ error: 5 }), fileList, ok({ error: 0 }));

        const result = await settle(add(Client.QNAPDownloadStationWebUI));

        expect(result.success).toBe(true);
        expect(requests(fetch).at(-1)).toBe("POST /downloadstation/V4/Task/SetFile");
        expect(formBody(fetch, 4)).toEqual({ sid: "sid", hash: HASH, index: "1", priority: "0" });
    });

    it("reports a refused file", async () => {
        queueFetch(ok({ sid: "sid" }), ok({ error: 0 }), fileList, ok({ error: 16387, reason: "inactive" }));

        const result = await add(Client.QNAPDownloadStationWebUI);
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toContain("Task/SetFile failed with error 16387 inactive");
    });
});

describe("Synology Download Station", () => {
    const api = { path: "entry.cgi", minVersion: 1, maxVersion: 2 };
    const apis = {
        "SYNO.API.Auth": { path: "auth.cgi", minVersion: 1, maxVersion: 7 },
        "SYNO.DownloadStation2.Task": api,
        "SYNO.DownloadStation2.Task.BT.File": api,
    };
    const login = ok({ success: true, data: { sid: "sid" } });

    it("waits for the task to become active, then skips the files", async () => {
        const fetch = queueFetch(
            ok({ success: true, data: apis }),
            login,
            ok({ success: true, data: { task_id: ["dbid_7"] } }),
            ok({ success: false, error: { code: 1913 } }),
            ok({ success: true, data: { items: [{ index: 0 }, { index: 1 }, { index: 2 }] } }),
            ok({ success: true }),
        );

        const result = await settle(add(Client.SynologyDownloadStationWebUI));

        expect(result.success).toBe(true);
        expect(formBody(fetch, 5)).toEqual({
            api: "SYNO.DownloadStation2.Task.BT.File",
            version: "2",
            method: "set",
            _sid: "sid",
            task_id: '"dbid_7"',
            index: "[1]",
            wanted: "false",
        });
    });

    it("adds nothing when the NAS has no API for choosing files", async () => {
        const { "SYNO.DownloadStation2.Task.BT.File": _files, ...olderApis } = apis;
        const fetch = queueFetch(ok({ success: true, data: olderApis }), login);

        const result = await add(Client.SynologyDownloadStationWebUI);
        expect(result.success).toBe(false);
        expect(result.httpResponseBody).toContain("SYNO.DownloadStation2.Task.BT.File is not available");
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});
