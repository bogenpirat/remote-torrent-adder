import { type TorrentFileSelection } from "../models/torrent";
import { type TorrentDetails } from "./torrent-details";

export function canSelectFiles(details: TorrentDetails): boolean {
    return details.infoHashes.v1 !== null && details.files.length > 0;
}

export function buildFileSelection(details: TorrentDetails, unwanted: ReadonlySet<number>): TorrentFileSelection | undefined {
    if (unwanted.size === 0) {
        return undefined;
    }
    return {
        fileCount: details.files.length + details.paddingFileIndexes.length,
        paddingIndexes: details.paddingFileIndexes,
        unwantedIndexes: [...unwanted].sort((left, right) => left - right)
    };
}

export function listWantedIndexes({ fileCount, unwantedIndexes }: TorrentFileSelection): number[] {
    const unwanted = new Set(unwantedIndexes);
    return Array.from({ length: fileCount }, (_, index) => index).filter(index => !unwanted.has(index));
}

export function toClientFileIndexes(selection: TorrentFileSelection, clientFileCount: number): number[] {
    const { fileCount, paddingIndexes, unwantedIndexes } = selection;
    if (clientFileCount === fileCount) {
        return unwantedIndexes;
    }
    if (clientFileCount !== fileCount - paddingIndexes.length) {
        throw new Error(`The client lists ${clientFileCount} files instead of ${fileCount}`);
    }
    return unwantedIndexes.map(index => index - paddingIndexes.filter(paddingIndex => paddingIndex < index).length);
}
