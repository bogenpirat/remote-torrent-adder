import { type Page } from "@playwright/test";
import { test, expect, type ExtensionHarness } from "./fixtures/extension";
import { FakeQBittorrent } from "./fixtures/fake-qbittorrent";
import { makeSettings, makeWebUISettings } from "./fixtures/settings";
import { MULTI_FILE_TORRENT_NAME, StaticSite } from "./fixtures/static-site";

let site: StaticSite;
let client: FakeQBittorrent;

test.beforeEach(async () => {
    site = new StaticSite();
    client = new FakeQBittorrent({ fileCount: 3 });
    await site.start();
    await client.start();
});

test.afterEach(async () => {
    await site.stop();
    await client.stop();
});

async function startPartialAdd(extension: ExtensionHarness, showPerTorrentConfigSelector: boolean): Promise<Page> {
    await extension.seedSettings(
        makeSettings([
            makeWebUISettings({
                id: "webui-1",
                host: "127.0.0.1",
                port: client.port,
                useAlternativeLabelDirChooser: true,
                showPerTorrentConfigSelector,
            }),
        ]),
    );
    const popup = extension.context.waitForEvent("page");
    await extension.worker.evaluate(linkUrl => {
        const onClicked = chrome.contextMenus.onClicked as unknown as { dispatch: (info: object) => void };
        onClicked.dispatch({ menuItemId: "partial-server-0", linkUrl });
    }, `${site.baseUrl}/files/sample-pack.torrent`);
    const page = await popup;
    await expect(page.getByRole("heading", { name: MULTI_FILE_TORRENT_NAME })).toBeVisible();
    return page;
}

function skippedFileIds(): string | undefined {
    return client.requests.find(request => request.path === "/api/v2/torrents/filePrio")?.fields.id;
}

test.describe("adding a torrent partially", () => {
    test("adds it stopped, skips the deselected folder, then starts it", async ({ extension, logs }) => {
        const page = await startPartialAdd(extension, false);
        await expect(page.getByText("3 of 3 selected")).toBeVisible();

        await page.getByRole("checkbox", { name: "Extras" }).click();
        await expect(page.getByText("1 of 3 selected")).toBeVisible();
        await page.getByRole("button", { name: "Add Torrent" }).click();

        await expect.poll(() => client.pathsHit().at(-1)).toBe("/api/v2/torrents/start");
        expect(client.lastAddRequest()?.fields.stopped).toBe("true");
        expect(skippedFileIds()).toBe("1|2");
        await logs.waitForQuiet();
        const problems = logs.unexpectedProblems();
        expect(problems, logs.report(problems)).toEqual([]);
    });

    test("asks for the label afterwards when the per-torrent selector is on", async ({ extension }) => {
        const page = await startPartialAdd(extension, true);

        await page.getByRole("button", { name: /Extras/ }).click();
        await page.getByRole("checkbox", { name: "readme.txt" }).click();
        await page.getByRole("button", { name: "Continue" }).click();
        await page.getByRole("button", { name: "Add Torrent" }).click();

        await expect.poll(() => client.pathsHit().at(-1)).toBe("/api/v2/torrents/start");
        expect(skippedFileIds()).toBe("2");
    });
});
