import { type Page } from "@playwright/test";
import { test, expect, type ExtensionHarness } from "./fixtures/extension";
import { FakeQBittorrent } from "./fixtures/fake-qbittorrent";
import { makeSettings, makeWebUISettings } from "./fixtures/settings";
import { StaticSite, TORRENT_NAME } from "./fixtures/static-site";

const INFO_HASH = "0123456789abcdef0123456789abcdef01234567";

let site: StaticSite;
let client: FakeQBittorrent;

test.beforeEach(async ({ extension }) => {
    site = new StaticSite();
    client = new FakeQBittorrent();
    await site.start();
    await client.start();
    await extension.seedSettings(
        makeSettings([
            makeWebUISettings({ id: "webui-1", host: "127.0.0.1", port: client.port, useAlternativeLabelDirChooser: true }),
        ]),
    );
});

test.afterEach(async () => {
    await site.stop();
    await client.stop();
});

async function viewDetails(extension: ExtensionHarness, linkUrl: string): Promise<Page> {
    const details = extension.context.waitForEvent("page");
    await extension.worker.evaluate(url => {
        const onClicked = chrome.contextMenus.onClicked as unknown as { dispatch: (info: object) => void };
        onClicked.dispatch({ menuItemId: "torrent-details", linkUrl: url });
    }, linkUrl);
    return details;
}

test.describe("viewing torrent details", () => {
    test("shows the content of a .torrent file without sending it anywhere", async ({ extension, logs }) => {
        const page = await viewDetails(extension, `${site.baseUrl}/files/sample.torrent`);

        await expect(page.getByRole("heading", { name: TORRENT_NAME })).toBeVisible();
        await expect(page.getByRole("tabpanel")).toContainText("1 KiB");

        await page.getByRole("tab", { name: "Info" }).click();
        await expect(page.getByText("http://tracker.invalid/announce")).toBeVisible();
        await expect(page.getByText(/^[0-9a-f]{40}$/)).toBeVisible();

        await logs.waitForQuiet();
        expect(client.requests).toEqual([]);
        const problems = logs.unexpectedProblems();
        expect(problems, logs.report(problems)).toEqual([]);
    });

    test("shows what a magnet link contains", async ({ extension, logs }) => {
        const page = await viewDetails(extension, `magnet:?xt=urn:btih:${INFO_HASH}&dn=sample`);

        await expect(page.getByRole("heading", { name: "sample" })).toBeVisible();
        await expect(page.getByText(INFO_HASH)).toBeVisible();
        await expect(page.getByText(/don’t include a file list/)).toBeVisible();

        await logs.waitForQuiet();
        expect(client.requests).toEqual([]);
        const problems = logs.unexpectedProblems();
        expect(problems, logs.report(problems)).toEqual([]);
    });
});
