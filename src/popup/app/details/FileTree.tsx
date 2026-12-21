import { useMemo, useState } from 'react';
import { buildFileTree, filterFiles, listChildren, type FileTreeFolder } from '../../../util/file-tree';
import { categorizeFile } from '../../../util/file-types';
import { formatBytes, formatCount } from '../../../util/format';
import { type TorrentContentFile } from '../../../util/torrent-details';
import { cn } from '../../lib/utils';
import { categoryColor } from './categories';
import { PagedList } from './PagedList';

const FILTER_MIN_FILES = 8;
const INDENT_PX = 14;
const MAX_INDENT_DEPTH = 8;
const MAX_AUTO_OPEN_DEPTH = 3;

const ROW_CLASS = 'flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-xs';

const FILTER_CLASS = [
  'h-8 w-full shrink-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground',
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
].join(' ');

export function FileTree({ files }: { files: TorrentContentFile[] }) {
  const [query, setQuery] = useState('');
  const root = useMemo(() => buildFileTree(files), [files]);

  return (
    <div className="flex h-full flex-col gap-2">
      {files.length >= FILTER_MIN_FILES && (
        <input
          type="search"
          aria-label="Filter files"
          placeholder="Filter files…"
          value={query}
          onChange={event => setQuery(event.target.value)}
          className={FILTER_CLASS}
        />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {query.trim()
          ? <FilteredFiles key={query} files={files} query={query} />
          : <FolderContents folder={root} depth={0} />}
      </div>
    </div>
  );
}

function FilteredFiles({ files, query }: { files: TorrentContentFile[]; query: string }) {
  const matches = useMemo(() => filterFiles(files, query), [files, query]);
  if (matches.length === 0) {
    return <p className="py-4 text-center text-xs text-muted-foreground">No matching files.</p>;
  }
  return (
    <PagedList
      items={matches}
      renderItem={({ path, size }) => (
        <FileRow name={path.at(-1) ?? ''} folderPath={path.slice(0, -1).join('/')} size={size} depth={0} />
      )}
    />
  );
}

function FolderContents({ folder, depth }: { folder: FileTreeFolder; depth: number }) {
  const children = useMemo(() => listChildren(folder), [folder]);
  const startsOpen = children.length === 1 && depth < MAX_AUTO_OPEN_DEPTH;
  return (
    <PagedList
      items={children}
      renderItem={node => (node.kind === 'folder'
        ? <FolderRow folder={node} depth={depth} startsOpen={startsOpen} />
        : <FileRow name={node.name} size={node.size} depth={depth} />)}
    />
  );
}

function FolderRow({ folder, depth, startsOpen }: { folder: FileTreeFolder; depth: number; startsOpen: boolean }) {
  const [isOpen, setIsOpen] = useState(startsOpen);
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        title={folder.name}
        onClick={() => setIsOpen(open => !open)}
        className={cn(ROW_CLASS, 'hover:bg-accent hover:text-accent-foreground')}
        style={indentation(depth)}
      >
        <Chevron isOpen={isOpen} />
        <span className="min-w-0 flex-1 truncate font-medium">{folder.name}</span>
        <span className="shrink-0 text-muted-foreground">{formatCount(folder.fileCount, 'file')}</span>
        <SizeCell size={folder.size} />
      </button>
      {isOpen && <FolderContents folder={folder} depth={depth + 1} />}
    </>
  );
}

interface FileRowProps {
  name: string;
  folderPath?: string;
  size: number;
  depth: number;
}

function FileRow({ name, folderPath, size, depth }: FileRowProps) {
  return (
    <div className={ROW_CLASS} style={indentation(depth)} title={folderPath ? `${folderPath}/${name}` : name}>
      <span className="flex w-3 shrink-0 justify-center">
        <span className="size-2 rounded-full" style={{ backgroundColor: categoryColor(categorizeFile(name)) }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        {folderPath && <span className="block truncate text-muted-foreground">{folderPath}</span>}
      </span>
      <SizeCell size={size} />
    </div>
  );
}

function SizeCell({ size }: { size: number }) {
  return <span className="w-16 shrink-0 text-right tabular-nums text-muted-foreground">{formatBytes(size)}</span>;
}

function Chevron({ isOpen }: { isOpen: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className={cn('size-3 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')}
    >
      <path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function indentation(depth: number): React.CSSProperties {
  return { paddingLeft: 8 + Math.min(depth, MAX_INDENT_DEPTH) * INDENT_PX };
}
