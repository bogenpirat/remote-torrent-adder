import { test, expect } from "../../e2e/fixtures/extension";
import { addViaExtension } from "./fixtures/add-via-extension";
import { defineClientSuite } from "./fixtures/client-suite";
import { rqbit } from "./fixtures/clients/rqbit";
import { PADDED_TORRENT_FILES, selectionWithout } from "./fixtures/torrents";

test.describe("rqbit", () => {
    const suite = defineClientSuite(rqbit);

    test("leaves the files of an already added torrent alone and says so", async ({ extension, logs }) => {
        const torrent = suite.torrents().createPaddedTorrent();
        await suite.addAndFind(extension, logs, { torrent });

        const notification = await addViaExtension(extension, torrent.url, { fileSelection: selectionWithout("b.bin") });

        expect(notification.title).toBe("Torrent adding failed");
        expect(notification.message).toContain("already in rqbit");
        expect(await rqbit.wantedFiles(torrent.infoHash)).toEqual(PADDED_TORRENT_FILES);
    });
});
