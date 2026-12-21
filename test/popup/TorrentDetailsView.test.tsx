import { describe, it, expect, vi, beforeEach } from "vitest";
import { webcrypto } from "node:crypto";
import bencode from "bencode";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { readDetailsTorrent } = vi.hoisted(() => ({ readDetailsTorrent: vi.fn() }));
vi.mock("../../src/util/buffered-torrent", () => ({ readDetailsTorrent }));

import TorrentDetailsView from "../../src/popup/app/details/TorrentDetailsView";
import { makeFileTorrent, makeMagnetTorrent } from "../helpers/fixtures";

const HEX_HASH = "0123456789abcdef0123456789abcdef01234567";

vi.stubGlobal("crypto", webcrypto);

interface BencodedFile {
    length: number;
    path: string[];
}

const SHOW_FILES: BencodedFile[] = [
    { length: 3 * 1024 ** 2, path: ["Season 1", "episode.mkv"] },
    { length: 1024, path: ["readme.txt"] },
];

function numberedFiles(count: number): BencodedFile[] {
    return Array.from({ length: count }, (_, index) => ({ length: 1, path: [`file-${index}.bin`] }));
}

async function renderFileTorrent(files: BencodedFile[], extra: Record<string, unknown> = {}) {
    const bytes = bencode.encode({
        announce: "https://tracker.one/announce",
        ...extra,
        info: { name: "Some Show", files, private: 1 },
    }) as Uint8Array<ArrayBuffer>;
    readDetailsTorrent.mockResolvedValue(makeFileTorrent({ data: new Blob([bytes]) }));
    render(<TorrentDetailsView />);
    await screen.findByRole("heading", { name: "Some Show" });
}

beforeEach(() => {
    readDetailsTorrent.mockReset();
});

describe("TorrentDetailsView", () => {
    it("summarizes the torrent", async () => {
        await renderFileTorrent(SHOW_FILES);

        expect(screen.getByText("Private")).toBeInTheDocument();
        expect(screen.getByText("Total size").parentElement).toHaveTextContent("3 MiB");
        expect(screen.getByRole("img", { name: /Content by type: Video, 3 MiB in 1 file; Documents, 1 KiB in 1 file/ }))
            .toBeInTheDocument();
    });

    it("expands and collapses folders", async () => {
        await renderFileTorrent(SHOW_FILES);
        const folder = screen.getByRole("button", { name: /Season 1/ });
        expect(screen.queryByText("episode.mkv")).not.toBeInTheDocument();

        await userEvent.click(folder);
        expect(screen.getByText("episode.mkv")).toBeInTheDocument();

        await userEvent.click(folder);
        expect(screen.queryByText("episode.mkv")).not.toBeInTheDocument();
    });

    it("opens a folder right away when it is the only entry", async () => {
        await renderFileTorrent([{ length: 1, path: ["Only", "inside.txt"] }]);
        expect(screen.getByText("inside.txt")).toBeInTheDocument();
    });

    it("filters files by path and says so when nothing matches", async () => {
        await renderFileTorrent([...SHOW_FILES, ...numberedFiles(10)]);
        const filter = screen.getByRole("searchbox", { name: "Filter files" });

        await userEvent.type(filter, "season");
        expect(screen.getByText("episode.mkv")).toBeInTheDocument();
        expect(screen.queryByText("readme.txt")).not.toBeInTheDocument();

        await userEvent.type(filter, "zzz");
        expect(screen.getByText("No matching files.")).toBeInTheDocument();
    });

    it("renders long lists in steps", async () => {
        await renderFileTorrent(numberedFiles(250));
        const panel = within(screen.getByRole("tabpanel"));
        expect(panel.getAllByText(/^file-/)).toHaveLength(200);

        await userEvent.click(panel.getByRole("button", { name: /Show more \(50 left\)/ }));

        expect(panel.getAllByText(/^file-/)).toHaveLength(250);
        expect(panel.queryByRole("button", { name: /Show more/ })).not.toBeInTheDocument();
    });

    it("shows the metadata as plain text on the info tab", async () => {
        await renderFileTorrent(SHOW_FILES, { comment: "<b>visit</b> https://evil.example" });

        await userEvent.click(screen.getByRole("tab", { name: "Info" }));

        expect(screen.getByText("https://tracker.one/announce")).toBeInTheDocument();
        expect(screen.getByText("<b>visit</b> https://evil.example")).toBeInTheDocument();
        expect(screen.queryByRole("link")).not.toBeInTheDocument();
    });

    it("explains why a magnet link has no files and copies its hash", async () => {
        const user = userEvent.setup();
        readDetailsTorrent.mockResolvedValue(makeMagnetTorrent({ data: `magnet:?xt=urn:btih:${HEX_HASH}&dn=Cool+Torrent` }));
        render(<TorrentDetailsView />);

        expect(await screen.findByRole("heading", { name: "Cool Torrent" })).toBeInTheDocument();
        expect(screen.getByText(/don’t include a file list/)).toBeInTheDocument();
        expect(screen.queryByRole("tab")).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Copy info hash" }));
        expect(await navigator.clipboard.readText()).toBe(HEX_HASH);
        expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    });

    it("offers no way to add the torrent", async () => {
        await renderFileTorrent(SHOW_FILES);

        expect(screen.queryByRole("button", { name: /add/i })).not.toBeInTheDocument();
        expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    });

    it("says so when there is nothing to show", async () => {
        readDetailsTorrent.mockResolvedValue(null);
        render(<TorrentDetailsView />);
        expect(await screen.findByText("Nothing to show")).toBeInTheDocument();
    });

    it("reports a torrent it cannot read", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        readDetailsTorrent.mockRejectedValue(new Error("database is gone"));
        render(<TorrentDetailsView />);

        expect(await screen.findByText("Could not read the torrent")).toBeInTheDocument();
        expect(screen.getByText("database is gone")).toBeInTheDocument();
        expect(consoleError).toHaveBeenCalled();
    });
});
