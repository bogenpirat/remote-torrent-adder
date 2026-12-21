import { describe, it, expect, vi, beforeEach } from "vitest";
import { webcrypto } from "node:crypto";
import bencode from "bencode";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { loadPopupData, submitTorrent, submitTorrentWithDefaults } = vi.hoisted(() => ({
    loadPopupData: vi.fn(),
    submitTorrent: vi.fn(),
    submitTorrentWithDefaults: vi.fn(),
}));
vi.mock("../../src/popup/popup-data", () => ({ loadPopupData, submitTorrent, submitTorrentWithDefaults }));

import PartialAddView from "../../src/popup/app/PartialAddView";
import { type Torrent } from "../../src/models/torrent";
import { type PopupData } from "../../src/popup/popup-data";
import { callArgs } from "../helpers/assert";
import { makeFileTorrent, makeMagnetTorrent, makeWebUISettings } from "../helpers/fixtures";

vi.stubGlobal("crypto", webcrypto);

const SHOW_FILES = [
    { length: 3000, path: ["Season 1", "e01.mkv"] },
    { length: 2000, path: ["Season 1", "e02.mkv"] },
    { length: 10, path: ["readme.txt"] },
];

function fileTorrent(info: Record<string, unknown>): Torrent {
    return makeFileTorrent({ data: new Blob([bencode.encode({ info }) as Uint8Array<ArrayBuffer>]) });
}

function popupData(torrent: Torrent, asksForOptions: boolean): PopupData {
    return {
        torrent,
        webUiSettings: makeWebUISettings({ id: "w1", name: "Seedbox", showPerTorrentConfigSelector: asksForOptions }),
        supports: { label: true, directory: false, paused: false },
        initial: { label: "tv", directory: "", paused: false },
        auto: { label: false, directory: false },
        labelOptions: ["tv"],
        directoryOptions: [],
        clientSpecific: { descriptors: [], initial: {} },
    };
}

async function renderShow({ files = SHOW_FILES, asksForOptions = false } = {}) {
    const data = popupData(fileTorrent({ name: "Some Show", files }), asksForOptions);
    loadPopupData.mockResolvedValue(data);
    render(<PartialAddView />);
    await screen.findByRole("heading", { name: "Some Show" });
    return data;
}

const checkbox = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
    loadPopupData.mockReset();
    submitTorrent.mockReset().mockResolvedValue(undefined);
    submitTorrentWithDefaults.mockReset().mockResolvedValue(undefined);
    vi.spyOn(window, "close").mockImplementation(() => undefined);
});

describe("choosing files", () => {
    it("starts with everything selected and adds the torrent normally", async () => {
        const data = await renderShow();
        expect(checkbox("All files")).toBeChecked();
        expect(screen.getByText(/^3 of 3 selected/)).toBeInTheDocument();

        await userEvent.click(button("Add Torrent"));

        expect(submitTorrentWithDefaults).toHaveBeenCalledExactlyOnceWith(data, undefined);
        expect(window.close).toHaveBeenCalled();
    });

    it("sends the files that were deselected", async () => {
        await renderShow();

        await userEvent.click(checkbox("readme.txt"));
        await userEvent.click(button("Add Torrent"));

        expect(screen.getByText(/^2 of 3 selected/)).toBeInTheDocument();
        expect(callArgs(submitTorrentWithDefaults, 0)[1]).toEqual({ fileCount: 3, paddingIndexes: [], unwantedIndexes: [2] });
    });

    it("toggles a whole folder and shows when only part of it is selected", async () => {
        await renderShow();

        await userEvent.click(checkbox("Season 1"));
        expect(screen.getByText(/^1 of 3 selected/)).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: /Season 1/ }));
        await userEvent.click(checkbox("e02.mkv"));
        expect(checkbox("Season 1").indeterminate).toBe(true);
        expect(checkbox("All files").indeterminate).toBe(true);
        expect(screen.getByText(/^2 of 3 selected/)).toBeInTheDocument();

        await userEvent.click(checkbox("Season 1"));
        expect(checkbox("Season 1")).toBeChecked();
        expect(checkbox("Season 1").indeterminate).toBe(false);
    });

    it("refuses to add nothing", async () => {
        await renderShow();

        await userEvent.click(checkbox("All files"));

        expect(screen.getByText(/^0 of 3 selected/)).toBeInTheDocument();
        expect(button("Add Torrent")).toBeDisabled();
    });

    it("applies the select-all box to the filtered files only", async () => {
        const files = Array.from({ length: 9 }, (_, index) => ({ length: 1, path: [index < 2 ? `sample-${index}.mkv` : `e${index}.mkv`] }));
        await renderShow({ files });

        await userEvent.type(screen.getByRole("searchbox", { name: "Filter files" }), "sample");
        await userEvent.click(checkbox("All matching files"));
        await userEvent.click(button("Add Torrent"));

        expect(callArgs(submitTorrentWithDefaults, 0)[1].unwantedIndexes).toEqual([0, 1]);
    });

    it("shows why an add failed and allows another try", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        submitTorrentWithDefaults.mockRejectedValue(new Error("No WebUI found"));
        await renderShow();

        await userEvent.click(button("Add Torrent"));

        expect(await screen.findByRole("alert")).toHaveTextContent("No WebUI found");
        expect(button("Add Torrent")).toBeEnabled();
        expect(window.close).not.toHaveBeenCalled();
    });
});

describe("with the per-torrent selector enabled", () => {
    it("asks for label and directory afterwards and submits both together", async () => {
        await renderShow({ asksForOptions: true });

        await userEvent.click(checkbox("readme.txt"));
        await userEvent.click(button("Continue"));
        expect(submitTorrentWithDefaults).not.toHaveBeenCalled();
        await userEvent.click(button("Add Torrent"));

        expect(callArgs(submitTorrent, 0)[0]).toMatchObject({
            webUiId: "w1",
            label: "tv",
            fileSelection: { fileCount: 3, paddingIndexes: [], unwantedIndexes: [2] },
        });
    });
});

describe("when there is nothing to choose from", () => {
    it("says so when no torrent is waiting", async () => {
        loadPopupData.mockResolvedValue(null);
        render(<PartialAddView />);
        expect(await screen.findByText("Nothing to add")).toBeInTheDocument();
    });

    it.each([
        ["a magnet link", makeMagnetTorrent()],
        ["a v2-only torrent", fileTorrent({ name: "v2", "meta version": 2, "file tree": { "a.bin": { "": { length: 1 } } } })],
    ])("turns down %s", async (_description, torrent) => {
        loadPopupData.mockResolvedValue(popupData(torrent, false));
        render(<PartialAddView />);
        expect(await screen.findByText("Can’t pick files")).toBeInTheDocument();
    });

    it("shows why the torrent could not be read", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        loadPopupData.mockRejectedValue(new Error("Broken database"));
        render(<PartialAddView />);
        expect(await screen.findByText("Broken database")).toBeInTheDocument();
    });
});
