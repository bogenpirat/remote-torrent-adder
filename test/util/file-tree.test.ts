import { describe, it, expect } from "vitest";
import { buildFileTree, type FileTreeFolder, filterFiles, listChildren } from "../../src/util/file-tree";

const FILES = [
    { index: 0, path: ["Extras", "making-of.mkv"], size: 40 },
    { index: 1, path: ["movie.mkv"], size: 100 },
    { index: 2, path: ["Extras", "Stills", "10.jpg"], size: 1 },
    { index: 3, path: ["Extras", "Stills", "9.jpg"], size: 1 },
];

function folderNamed(parent: FileTreeFolder, name: string): FileTreeFolder {
    const folder = parent.folders.get(name);
    if (!folder) {
        throw new Error(`No folder named ${name}`);
    }
    return folder;
}

describe("buildFileTree", () => {
    it("sums sizes and file counts up through every folder", () => {
        const root = buildFileTree(FILES);
        const extras = folderNamed(root, "Extras");

        expect(root).toMatchObject({ size: 142, fileCount: 4 });
        expect(extras).toMatchObject({ size: 42, fileCount: 3 });
        expect(folderNamed(extras, "Stills")).toMatchObject({ size: 2, fileCount: 2 });
    });

    it("knows the indexes of all files below a folder", () => {
        const root = buildFileTree(FILES);

        expect(root.fileIndexes).toEqual([0, 1, 2, 3]);
        expect(folderNamed(root, "Extras").fileIndexes).toEqual([0, 2, 3]);
    });

    it("treats names that collide with object internals as ordinary names", () => {
        const root = buildFileTree([
            { index: 0, path: ["__proto__", "a.txt"], size: 1 },
            { index: 1, path: ["constructor", "b.txt"], size: 2 },
        ]);

        expect(listChildren(root).map(node => node.name)).toEqual(["constructor", "__proto__"]);
    });

    it("copes with extremely deep paths", () => {
        const depth = 20_000;
        const root = buildFileTree([{ index: 0, path: Array.from({ length: depth }, () => "d"), size: 1 }]);
        expect(root.fileCount).toBe(1);
    });
});

describe("listChildren", () => {
    it("puts the largest entries first and breaks ties in natural name order", () => {
        const root = buildFileTree(FILES);
        const stills = folderNamed(folderNamed(root, "Extras"), "Stills");

        expect(listChildren(root).map(node => node.name)).toEqual(["movie.mkv", "Extras"]);
        expect(listChildren(stills).map(node => node.name)).toEqual(["9.jpg", "10.jpg"]);
    });
});

describe("filterFiles", () => {
    it("matches the whole path, ignoring case and surrounding spaces", () => {
        expect(filterFiles(FILES, " EXTRAS/st ").map(file => file.path.at(-1))).toEqual(["10.jpg", "9.jpg"]);
    });

    it("returns nothing when no path matches", () => {
        expect(filterFiles(FILES, "subtitles")).toEqual([]);
    });
});
