import { type TorrentContentFile } from "./torrent-details";

export interface FileTreeFile {
    kind: "file";
    index: number;
    name: string;
    size: number;
}

export interface FileTreeFolder {
    kind: "folder";
    name: string;
    size: number;
    fileCount: number;
    fileIndexes: number[];
    folders: Map<string, FileTreeFolder>;
    files: FileTreeFile[];
}

export type FileTreeNode = FileTreeFile | FileTreeFolder;

const nameCollator = new Intl.Collator(undefined, { numeric: true });

export function buildFileTree(files: TorrentContentFile[]): FileTreeFolder {
    const root = createFolder("");
    for (const file of files) {
        addFile(root, file);
    }
    return root;
}

export function listChildren(folder: FileTreeFolder): FileTreeNode[] {
    return [...folder.folders.values(), ...folder.files].sort(compareNodes);
}

export function filterFiles(files: TorrentContentFile[], query: string): TorrentContentFile[] {
    const needle = query.trim().toLowerCase();
    return files
        .filter(file => file.path.join("/").toLowerCase().includes(needle))
        .sort((left, right) => right.size - left.size);
}

function addFile(root: FileTreeFolder, { index, path, size }: TorrentContentFile): void {
    let folder = root;
    countFile(folder, index, size);
    for (const segment of path.slice(0, -1)) {
        folder = openFolder(folder, segment);
        countFile(folder, index, size);
    }
    folder.files.push({ kind: "file", index, name: path.at(-1) ?? "", size });
}

function openFolder(parent: FileTreeFolder, name: string): FileTreeFolder {
    const folder = parent.folders.get(name) ?? createFolder(name);
    parent.folders.set(name, folder);
    return folder;
}

function createFolder(name: string): FileTreeFolder {
    return { kind: "folder", name, size: 0, fileCount: 0, fileIndexes: [], folders: new Map(), files: [] };
}

function countFile(folder: FileTreeFolder, index: number, size: number): void {
    folder.size += size;
    folder.fileCount += 1;
    folder.fileIndexes.push(index);
}

function compareNodes(left: FileTreeNode, right: FileTreeNode): number {
    return right.size - left.size || nameCollator.compare(left.name, right.name);
}
