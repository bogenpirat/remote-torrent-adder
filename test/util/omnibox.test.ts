import { describe, it, expect, vi, beforeEach } from "vitest";
import { callArgs } from "../helpers/assert";

const { dispatchPreAddTorrent, showNotification, isFirefox } = vi.hoisted(() => ({
    dispatchPreAddTorrent: vi.fn(() => Promise.resolve()),
    showNotification: vi.fn(),
    isFirefox: vi.fn(() => false),
}));
vi.mock("../../src/util/messaging", () => ({ dispatchPreAddTorrent }));
vi.mock("../../src/util/notifications", () => ({ showNotification }));
vi.mock("../../src/util/platform", () => ({ isFirefox }));

import { findMatchingWebUis, parseOmniboxInput, registerOmniboxListeners } from "../../src/util/omnibox";
import { PreAddTorrentMessage } from "../../src/models/messages";
import { QBittorrentWebUI } from "../../src/webuis/qbittorrent-webui";
import { makeWebUISettings, seedWebUISettings } from "../helpers/fixtures";

const MAGNET = "magnet:?xt=urn:btih:abc123&dn=Cool+Torrent";
const TORRENT_URL = "https://tracker.example/file.torrent?a=1&b=2";

const settingsFor = (names: string[]) => names.map((name, index) => makeWebUISettings({ id: `id-${index + 1}`, name }));
const webUisFor = (names: string[]) => settingsFor(names).map(settings => new QBittorrentWebUI(settings));
const matchedIds = (query: string, names: string[]) =>
    findMatchingWebUis(query, webUisFor(names)).map(webUi => webUi.settings.id);

function listenerOf(event: "onInputStarted" | "onInputChanged" | "onInputEntered") {
    return callArgs((chrome.omnibox[event] as any).addListener)[0];
}

async function type(text: string): Promise<chrome.omnibox.SuggestResult[]> {
    registerOmniboxListeners();
    return new Promise(resolve => listenerOf("onInputChanged")(text, resolve));
}

async function enter(text: string): Promise<void> {
    registerOmniboxListeners();
    listenerOf("onInputEntered")(text, "currentTab");
    await vi.waitFor(() => {
        expect(dispatchPreAddTorrent.mock.calls.length + showNotification.mock.calls.length).toBe(1);
    });
}

function defaultDescription(): string {
    return (chrome.omnibox.setDefaultSuggestion as any).mock.lastCall[0].description;
}

beforeEach(() => {
    dispatchPreAddTorrent.mockClear();
    showNotification.mockClear();
    isFirefox.mockReturnValue(false);
});

describe("parseOmniboxInput", () => {
    it.each([
        [MAGNET, MAGNET, ""],
        [`  ${TORRENT_URL}  `, TORRENT_URL, ""],
        [`${MAGNET} Home Server`, MAGNET, "Home Server"],
        [`Home Server ${TORRENT_URL}`, TORRENT_URL, "Home Server"],
        ["Home Server", null, "Home Server"],
        ["", null, ""],
    ])("splits %j into link and client", (text, link, clientQuery) => {
        expect(parseOmniboxInput(text)).toEqual({ link, clientQuery });
    });
});

describe("findMatchingWebUis", () => {
    const names = ["Home Server", "Seedbox", "Seedbox Backup"];

    it("falls back to the primary client without a query", () => {
        expect(matchedIds("", names)).toEqual(["id-1"]);
    });

    it("matches names regardless of case and spacing", () => {
        expect(matchedIds("home   SERVER", names)).toEqual(["id-1"]);
    });

    it("prefers an exact name over names that merely start with it", () => {
        expect(matchedIds("seedbox", names)).toEqual(["id-2"]);
    });

    it("prefers a prefix over a match further inside a name", () => {
        expect(matchedIds("ser", ["Home Server", "Serverless"])).toEqual(["id-2"]);
    });

    it("matches inside a name when nothing starts with the query", () => {
        expect(matchedIds("backup", names)).toEqual(["id-3"]);
    });

    it("reports every client an ambiguous query matches", () => {
        expect(matchedIds("seed", names)).toEqual(["id-2", "id-3"]);
    });

    it("accepts the position in the client list", () => {
        expect(matchedIds("3", names)).toEqual(["id-3"]);
        expect(matchedIds("4", names)).toEqual([]);
    });

    it("prefers a client named like a number over the position", () => {
        expect(matchedIds("1", ["Home", "1"])).toEqual(["id-2"]);
    });
});

describe("omnibox suggestions", () => {
    it("shows the usage hint as soon as the keyword is entered", () => {
        registerOmniboxListeners();
        listenerOf("onInputStarted")();
        expect(defaultDescription()).toContain("magnet or torrent link");
    });

    it("shows the usage hint while there is no link", async () => {
        seedWebUISettings(settingsFor(["Home"]));
        expect(await type("magn")).toEqual([]);
        expect(defaultDescription()).toContain("magnet or torrent link");
    });

    it("defaults to the primary client and offers the others", async () => {
        seedWebUISettings(settingsFor(["Home", "Seedbox"]));
        expect(await type(MAGNET)).toEqual([
            { content: `${MAGNET} Seedbox`, description: "Add torrent to Seedbox" },
        ]);
        expect(defaultDescription()).toBe("Add torrent to Home");
    });

    it("narrows the suggestions down to an ambiguous query's matches", async () => {
        seedWebUISettings(settingsFor(["Home", "Seedbox A", "Seedbox B"]));
        const suggestions = await type(`${MAGNET} seed`);
        expect(suggestions.map(suggestion => suggestion.content)).toEqual([
            `${MAGNET} Seedbox A`,
            `${MAGNET} Seedbox B`,
        ]);
        expect(defaultDescription()).toBe("Several clients match &quot;seed&quot;");
    });

    it("offers every client when the query matches none", async () => {
        seedWebUISettings(settingsFor(["Home", "Seedbox"]));
        expect(await type(`${MAGNET} nope`)).toHaveLength(2);
        expect(defaultDescription()).toBe("No client matches &quot;nope&quot;");
    });

    it("refers to unnamed and identically named clients by position", async () => {
        seedWebUISettings(settingsFor(["Home", "", "Twin", "Twin"]));
        expect(await type(MAGNET)).toEqual([
            { content: `${MAGNET} 2`, description: "Add torrent to Unnamed WebUI (2)" },
            { content: `${MAGNET} 3`, description: "Add torrent to Twin (3)" },
            { content: `${MAGNET} 4`, description: "Add torrent to Twin (4)" },
        ]);
    });

    it("escapes client names for Chrome's XML descriptions", async () => {
        seedWebUISettings(settingsFor(["Tom & <Jerry>"]));
        await type(MAGNET);
        expect(defaultDescription()).toBe("Add torrent to Tom &amp; &lt;Jerry&gt;");
    });

    it("leaves client names alone for Firefox's plain-text descriptions", async () => {
        isFirefox.mockReturnValue(true);
        seedWebUISettings(settingsFor(["Tom & <Jerry>"]));
        await type(MAGNET);
        expect(defaultDescription()).toBe("Add torrent to Tom & <Jerry>");
    });
});

describe("omnibox submission", () => {
    it("sends a bare link to the primary client", async () => {
        seedWebUISettings(settingsFor(["Home", "Seedbox"]));
        await enter(TORRENT_URL);
        expect(dispatchPreAddTorrent).toHaveBeenCalledWith(
            { action: PreAddTorrentMessage.action, url: TORRENT_URL, webUiId: "id-1" },
            1,
        );
    });

    it("sends the link to the client named after it", async () => {
        seedWebUISettings(settingsFor(["Home", "Seedbox"]));
        await enter(`${MAGNET} seedbox`);
        expect(callArgs(dispatchPreAddTorrent)[0]).toMatchObject({ url: MAGNET, webUiId: "id-2" });
    });

    it.each(["nope", "seed"])("adds nothing when %j does not identify one client", async query => {
        seedWebUISettings(settingsFor(["Home", "Seedbox A", "Seedbox B"]));
        await enter(`${MAGNET} ${query}`);
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
        expect(callArgs(showNotification)[1]).toContain(`"${query}"`);
    });

    it("reports input without a link", async () => {
        seedWebUISettings(settingsFor(["Home"]));
        await enter("ubuntu iso");
        expect(dispatchPreAddTorrent).not.toHaveBeenCalled();
        expect(callArgs(showNotification)[0]).toBe("No torrent link found");
    });

    it("leaves reporting a missing configuration to the add flow", async () => {
        seedWebUISettings([]);
        await enter(`${MAGNET} seedbox`);
        expect(callArgs(dispatchPreAddTorrent)[0].webUiId).toBeUndefined();
    });
});
