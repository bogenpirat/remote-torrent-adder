import { test, expect, type ExtensionHarness } from "./fixtures/extension";
import { FakeQBittorrent } from "./fixtures/fake-qbittorrent";
import { makeSettings, makeWebUISettings } from "./fixtures/settings";

const MAGNET = "magnet:?xt=urn:btih:c12fe1c06bba254a9dc9f519b335aa7c1367a88a&dn=Omnibox";

let primary: FakeQBittorrent;
let secondary: FakeQBittorrent;

test.beforeEach(async () => {
    primary = new FakeQBittorrent();
    secondary = new FakeQBittorrent();
    await primary.start();
    await secondary.start();
});

test.afterEach(async () => {
    await primary.stop();
    await secondary.stop();
});

async function enterInOmnibox(extension: ExtensionHarness, input: string): Promise<void> {
    await extension.worker.evaluate(text => {
        const { onInputChanged, onInputEntered } = chrome.omnibox as unknown as Record<
            "onInputChanged" | "onInputEntered",
            { dispatch: (...args: unknown[]) => void }
        >;
        onInputChanged.dispatch(text, () => undefined);
        onInputEntered.dispatch(text, "currentTab");
    }, input);
}

test("the browser accepts the rta keyword", async ({ extension }) => {
    expect(await extension.evaluate(() => chrome.runtime.getManifest().omnibox)).toEqual({ keyword: "rta" });
});

test("the rta keyword sends a magnet link to the named client", async ({ extension, logs }) => {
    await extension.seedSettings(makeSettings([
        makeWebUISettings({ id: "webui-1", name: "Home", port: primary.port }),
        makeWebUISettings({ id: "webui-2", name: "Tom & Jerry", port: secondary.port }),
    ]));

    await enterInOmnibox(extension, `${MAGNET} tom`);

    await expect.poll(() => secondary.pathsHit()).toContain("/api/v2/torrents/add");
    await logs.waitForQuiet();

    expect(secondary.lastAddRequest()!.fields).toMatchObject({ urls: MAGNET });
    expect(primary.pathsHit()).not.toContain("/api/v2/torrents/add");

    const problems = logs.unexpectedProblems();
    expect(problems, logs.report(problems)).toEqual([]);
});
