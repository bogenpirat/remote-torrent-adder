import { describe, it, expect, vi, beforeEach } from "vitest";
import { callArgs } from "../helpers/assert";

// Stub out the messaging module so we can observe dispatched torrents without
// pulling in the whole service-worker dependency graph.
const { dispatchPartialAdd, dispatchPreAddTorrent, dispatchTorrentDetails, addTorrentToWebUiById } = vi.hoisted(() => ({
    dispatchPartialAdd: vi.fn(),
    dispatchTorrentDetails: vi.fn(),
    dispatchPreAddTorrent: vi.fn(),
    addTorrentToWebUiById: vi.fn(),
}));
vi.mock("../../src/util/messaging", () => ({ dispatchPartialAdd, dispatchPreAddTorrent, dispatchTorrentDetails, addTorrentToWebUiById }));

import { refreshContextMenu, registerContextMenuClickListener } from "../../src/util/context-menu";
import { PreAddTorrentMessage } from "../../src/models/messages";
import { ElementumWebUI } from "../../src/webuis/elementum-webui";
import { QBittorrentWebUI } from "../../src/webuis/qbittorrent-webui";
import { makeWebUISettings, seedWebUISettings } from "../helpers/fixtures";

const settingsFor = (id: string, name: string) => makeWebUISettings({ id, name, host: "h", port: 8080 });
const webUi = (id: string, name: string) => new QBittorrentWebUI(settingsFor(id, name));

const clickData = (menuItemId: string): any => ({ menuItemId, linkUrl: "http://x/file.torrent" });
const tab: any = { windowId: 11 };

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function clickListener() {
    const calls = (chrome.contextMenus.onClicked.addListener as any).mock.calls;
    return calls[calls.length - 1][0];
}

/** Registers the listener, seeds the given webuis, then fires one menu click. */
async function click(menuItemId: string, webuis: ReturnType<typeof settingsFor>[]) {
    seedWebUISettings(webuis);
    registerContextMenuClickListener();
    clickListener()(clickData(menuItemId), tab);
    await flush();
}

beforeEach(() => {
    dispatchPartialAdd.mockClear();
    dispatchPreAddTorrent.mockClear();
    dispatchTorrentDetails.mockClear();
    addTorrentToWebUiById.mockClear();
});

describe("refreshContextMenu", () => {
    const createdItems = (): any[] => (chrome.contextMenus.create as any).mock.calls.map((c: any[]) => c[0]);

    it("offers the server, a partial add and the details entry for a single webui", async () => {
        await refreshContextMenu([webUi("a", "Server A")]);
        expect(createdItems().map(item => item.id))
            .toEqual(["server-main", "server-0", "details-separator", "partial-main", "partial-server-0", "torrent-details"]);
    });

    it("lists every server below Add partially, in order", async () => {
        await refreshContextMenu([webUi("a", "Server A"), webUi("b", "Server B")]);
        const items = createdItems();
        expect(items.find(item => item.id === "partial-main")).toMatchObject({ title: "Add partially", parentId: "server-main" });
        expect(items.filter(item => item.parentId === "partial-main").map(item => [item.title, item.enabled]))
            .toEqual([["Server A", true], ["Server B", true]]);
    });

    it("greys out servers whose client can't add single files", async () => {
        await refreshContextMenu([new ElementumWebUI(settingsFor("a", "Kodi"))]);
        expect(createdItems().find(item => item.id === "partial-server-0"))
            .toMatchObject({ title: "Kodi (not supported)", enabled: false });
    });

    it("keeps partial adds away from magnet links", async () => {
        await refreshContextMenu([webUi("a", "Server A")]);
        const partialItems = createdItems().filter(item => item.id.startsWith("partial-"));
        expect(partialItems.map(item => item.targetUrlPatterns)).toEqual([["*://*/*"], ["*://*/*"]]);
    });

    it("offers only the details entry when no webui is configured", async () => {
        await refreshContextMenu([]);
        expect(createdItems().map(item => item.id)).toEqual(["server-main", "torrent-details"]);
    });

    it("keeps the details entry last when there are several webuis", async () => {
        await refreshContextMenu([webUi("a", "Server A"), webUi("b", "Server B")]);
        expect(createdItems().at(-1)).toMatchObject({
            id: "torrent-details",
            title: "View torrent details",
            contexts: ["link"],
            parentId: "server-main",
        });
    });

    it("gives an unnamed webui a title, because the browser rejects empty ones", async () => {
        await refreshContextMenu([webUi("a", "")]);
        expect(createdItems().find(item => item.id === "server-0").title).toBe("Unnamed WebUI");
    });

    it("creates per-server, separator and send-all entries for multiple webuis", async () => {
        await refreshContextMenu([webUi("a", "Server A"), webUi("b", "Server B")]);
        const created = (chrome.contextMenus.create as any).mock.calls.map((c: any[]) => c[0].id);
        expect(created).toContain("server-0");
        expect(created).toContain("server-1");
        expect(created).toContain("sendall-separator");
        expect(created).toContain("server-all");
    });

    it("lists the per-server entries in the order the webuis are given", async () => {
        await refreshContextMenu([webUi("a", "Server A"), webUi("b", "Server B"), webUi("c", "Server C")]);
        const perServer = (chrome.contextMenus.create as any).mock.calls
            .map((c: any[]) => c[0])
            .filter((item: any) => /^server-\d+$/.test(item.id));
        expect(perServer.map((item: any) => item.title)).toEqual(["Server A", "Server B", "Server C"]);
    });

    it("waits for the previous menu to be cleared before creating anything", async () => {
        const order: string[] = [];
        let resolveRemoveAll: () => void = () => undefined;
        (chrome.contextMenus.removeAll as any).mockImplementation(
            () => new Promise<void>(resolve => {
                order.push("removeAll:start");
                resolveRemoveAll = () => {
                    order.push("removeAll:done");
                    resolve();
                };
            })
        );
        (chrome.contextMenus.create as any).mockImplementation((opts: any) => {
            order.push(`create:${opts.id}`);
            return opts.id;
        });

        const refreshed = refreshContextMenu([webUi("a", "A")]);
        await flush();
        expect(order).toEqual(["removeAll:start"]);

        resolveRemoveAll();
        await refreshed;

        expect(order.slice(0, 3)).toEqual(["removeAll:start", "removeAll:done", "create:server-main"]);
    });

    it("serializes concurrent refreshes so ids are never created twice", async () => {
        const order: string[] = [];
        const pendingRemoveAlls: (() => void)[] = [];
        (chrome.contextMenus.removeAll as any).mockImplementation(
            () => new Promise<void>(resolve => {
                order.push("removeAll");
                pendingRemoveAlls.push(resolve);
            })
        );
        (chrome.contextMenus.create as any).mockImplementation((opts: any) => {
            order.push(`create:${opts.id}`);
            return opts.id;
        });

        const first = refreshContextMenu([webUi("a", "A")]);
        const second = refreshContextMenu([webUi("a", "A")]);
        await flush();

        expect(pendingRemoveAlls).toHaveLength(1);
        pendingRemoveAlls[0]!();
        await first;
        await flush();

        pendingRemoveAlls[1]!();
        await second;

        const oneRefresh = [
            "removeAll",
            "create:server-main",
            "create:server-0",
            "create:details-separator",
            "create:partial-main",
            "create:partial-server-0",
            "create:torrent-details",
        ];
        expect(order).toEqual([...oneRefresh, ...oneRefresh]);
    });

    it("reports a failed menu creation instead of swallowing it", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        (chrome.contextMenus.create as any).mockImplementation((opts: any, cb?: () => void) => {
            (chrome.runtime as any).lastError = { message: "Cannot create item with duplicate id" };
            cb?.();
            (chrome.runtime as any).lastError = undefined;
            return opts.id;
        });

        await refreshContextMenu([webUi("a", "A")]);

        expect(consoleError).toHaveBeenCalledWith(
            "Failed creating context menu item server-main",
            "Cannot create item with duplicate id"
        );
        consoleError.mockRestore();
    });
});

describe("registerContextMenuClickListener", () => {
    it("registers the listener without needing any settings loaded first", () => {
        registerContextMenuClickListener();
        expect(chrome.contextMenus.onClicked.addListener).toHaveBeenCalledTimes(1);
        expect(chrome.storage.local.get).not.toHaveBeenCalled();
    });

    it("dispatches a pre-add for the first webui on its entry", async () => {
        await click("server-0", [settingsFor("a", "Server A")]);
        expect(dispatchPreAddTorrent).toHaveBeenCalledTimes(1);
        const [message, windowId] = callArgs(dispatchPreAddTorrent, 0);
        expect(message.action).toBe(PreAddTorrentMessage.action);
        expect(message.webUiId).toBe("a");
        expect(message.url).toBe("http://x/file.torrent");
        expect(windowId).toBe(11);
    });

    it("dispatches a pre-add for the indexed webui", async () => {
        await click("server-1", [settingsFor("a", "A"), settingsFor("b", "B")]);
        expect(callArgs(dispatchPreAddTorrent, 0)[0].webUiId).toBe("b");
    });

    it("adds the torrent directly to every webui on send-all, bypassing the selector", async () => {
        await click("server-all", [settingsFor("a", "A"), settingsFor("b", "B")]);
        expect(addTorrentToWebUiById).toHaveBeenCalledTimes(2);
        expect(addTorrentToWebUiById.mock.calls.map((c: any[]) => c[0])).toEqual(["a", "b"]);
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
    });

    it("picks up webuis added after the listener was registered", async () => {
        registerContextMenuClickListener();
        seedWebUISettings([settingsFor("late", "Added Later")]);
        clickListener()(clickData("server-0"), tab);
        await flush();
        expect(callArgs(dispatchPreAddTorrent, 0)[0].webUiId).toBe("late");
    });

    it("falls back to the last focused window when the click carries no tab", async () => {
        seedWebUISettings([settingsFor("a", "A")]);
        registerContextMenuClickListener();
        clickListener()(clickData("server-0"), undefined);
        await flush();
        expect(callArgs(dispatchPreAddTorrent, 0)[1]).toBe(1);
    });

    it("starts a partial add for the indexed webui", async () => {
        await click("partial-server-1", [settingsFor("a", "A"), settingsFor("b", "B")]);
        expect(dispatchPartialAdd).toHaveBeenCalledTimes(1);
        const [target, url, windowId, context] = callArgs(dispatchPartialAdd, 0);
        expect(target.settings.id).toBe("b");
        expect(url).toBe("http://x/file.torrent");
        expect(windowId).toBe(11);
        expect(context).toMatchObject({ frameId: 0 });
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
    });

    it("shows the details without adding anything to a webui", async () => {
        await click("torrent-details", [settingsFor("a", "A"), settingsFor("b", "B")]);
        expect(dispatchTorrentDetails).toHaveBeenCalledExactlyOnceWith(
            "http://x/file.torrent",
            11,
            expect.objectContaining({ frameId: 0 }),
        );
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
        expect(addTorrentToWebUiById).not.toHaveBeenCalled();
    });

    it("shows the details when no webui is configured", async () => {
        await click("torrent-details", []);
        expect(dispatchTorrentDetails).toHaveBeenCalledTimes(1);
    });

    it("ignores clicks on unrelated menu entries", async () => {
        await click("some-other-extension-item", [settingsFor("a", "A")]);
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
        expect(addTorrentToWebUiById).not.toHaveBeenCalled();
    });

    it("ignores a per-server click whose index no longer exists", async () => {
        const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        await click("server-7", [settingsFor("a", "A")]);
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
        expect(addTorrentToWebUiById).not.toHaveBeenCalled();
        expect(consoleWarn).toHaveBeenCalledWith(
            "Context menu clicked, but no matching WebUI is configured.",
            "server-7",
        );
    });
});
