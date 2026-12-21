import { test, expect } from "../../e2e/fixtures/extension";
import { addViaExtension } from "./fixtures/add-via-extension";
import { defineClientSuite } from "./fixtures/client-suite";
import { transmission } from "./fixtures/clients/transmission";
import { PADDED_TORRENT_FILES, selectionWithout } from "./fixtures/torrents";

test.describe("Transmission", () => {
    const suite = defineClientSuite(transmission);

    test("leaves the files of an already added torrent alone and says so", async ({ extension, logs }) => {
        const torrent = suite.torrents().createPaddedTorrent();
        await suite.addAndFind(extension, logs, { torrent });

        const notification = await addViaExtension(extension, torrent.url, { fileSelection: selectionWithout("b.bin") });

        expect(notification.title).toBe("Torrent adding failed");
        expect(notification.message).toContain("already in Transmission");
        expect(await transmission.wantedFiles(torrent.infoHash)).toEqual(PADDED_TORRENT_FILES);
    });
});
