import { type TorrentContentFile } from "./torrent-details";

export const FILE_CATEGORIES = ["video", "audio", "images", "documents", "archives", "programs", "other"] as const;

export type FileCategory = typeof FILE_CATEGORIES[number];

export interface CategoryShare {
    category: FileCategory;
    size: number;
    fileCount: number;
}

const EXTENSIONS: Record<FileCategory, string> = {
    video: "mkv mp4 m4v avi mov wmv flv webm mpg mpeg ts m2ts mts vob ogv 3gp divx rm rmvb",
    audio: "mp3 flac m4a m4b aac ogg oga opus wav wma ape alac aiff aif dsf dff mka mid midi",
    images: "jpg jpeg png gif webp bmp tif tiff svg heic heif avif ico psd raw cr2 nef",
    documents: "pdf epub mobi azw azw3 djvu doc docx odt rtf txt md nfo html htm xls xlsx ods csv ppt pptx odp cbr cbz "
        + "srt sub idx ass ssa vtt sup cue log m3u m3u8 sfv md5 json xml",
    archives: "zip rar 7z tar gz tgz bz2 xz zst lz iso img bin mdf nrg vhd vhdx vmdk qcow2 cab",
    programs: "exe msi msix bat cmd com scr ps1 vbs js jar lnk dll sh run appimage deb rpm apk xapk ipa dmg pkg app",
    other: ""
};

const SPLIT_ARCHIVE_EXTENSION = /^[rz]?\d{2,3}$/;

const CATEGORY_BY_EXTENSION = new Map<string, FileCategory>(
    FILE_CATEGORIES.flatMap(category => EXTENSIONS[category].split(" ").map(extension => [extension, category] as const))
);

export function categorizeFile(fileName: string): FileCategory {
    const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? "";
    if (SPLIT_ARCHIVE_EXTENSION.test(extension)) {
        return "archives";
    }
    return CATEGORY_BY_EXTENSION.get(extension) ?? "other";
}

export function summarizeCategories(files: TorrentContentFile[]): CategoryShare[] {
    const shares: Record<string, CategoryShare> = Object.fromEntries(
        FILE_CATEGORIES.map(category => [category, { category, size: 0, fileCount: 0 }])
    );
    for (const file of files) {
        const share = shares[categorizeFile(file.path.at(-1) ?? "")];
        if (share) {
            share.size += file.size;
            share.fileCount += 1;
        }
    }
    return Object.values(shares).filter(share => share.fileCount > 0);
}
