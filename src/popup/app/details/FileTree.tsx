import { useEffect, useMemo, useRef, useState } from 'react';
import { buildFileTree, filterFiles, listChildren, type FileTreeFolder } from '../../../util/file-tree';
import { categorizeFile } from '../../../util/file-types';
import { formatBytes, formatCount } from '../../../util/format';
import { type TorrentContentFile } from '../../../util/torrent-details';
import { cn } from '../../lib/utils';
import { categoryColor } from './categories';
import { PagedList } from './PagedList';

const FILTER_MIN_FILES = 8;
const BASE_INDENT_PX = 8;
const INDENT_PX = 14;
const MAX_INDENT_DEPTH = 8;
const MAX_AUTO_OPEN_DEPTH = 3;

const ROW_CLASS = 'flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-xs';

const FILTER_CLASS = [
  'h-8 w-full shrink-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground',
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
].join(' ');

export interface FileTreeSelection {
  unwanted: ReadonlySet<number>;
  setWanted: (indexes: number[], wanted: boolean) => void;
}

interface FileTreeProps {
  files: TorrentContentFile[];
  selection?: FileTreeSelection;
}

export function FileTree({ files, selection }: FileTreeProps) {
  const [query, setQuery] = useState('');
  const root = useMemo(() => buildFileTree(files), [files]);
  const isFiltering = query.trim() !== '';
  const matches = useMemo(() => (isFiltering ? filterFiles(files, query) : files), [files, query, isFiltering]);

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
      {selection && matches.length > 1 && (
        <label className="flex shrink-0 items-center gap-2 px-2 text-xs font-medium">
          <WantedCheckbox
            label={isFiltering ? 'All matching files' : 'All files'}
            indexes={matches.map(file => file.index)}
            selection={selection}
          />
          {isFiltering ? 'All matching files' : 'All files'}
        </label>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isFiltering
          ? <FilteredFiles key={query} matches={matches} selection={selection} />
          : <FolderContents folder={root} depth={0} selection={selection} />}
      </div>
    </div>
  );
}

function FilteredFiles({ matches, selection }: { matches: TorrentContentFile[]; selection?: FileTreeSelection }) {
  if (matches.length === 0) {
    return <p className="py-4 text-center text-xs text-muted-foreground">No matching files.</p>;
  }
  return (
    <PagedList
      items={matches}
      renderItem={({ index, path, size }) => (
        <FileRow
          index={index}
          name={path.at(-1) ?? ''}
          folderPath={path.slice(0, -1).join('/')}
          size={size}
          depth={0}
          selection={selection}
        />
      )}
    />
  );
}

interface FolderContentsProps {
  folder: FileTreeFolder;
  depth: number;
  selection?: FileTreeSelection;
}

function FolderContents({ folder, depth, selection }: FolderContentsProps) {
  const children = useMemo(() => listChildren(folder), [folder]);
  const startsOpen = children.length === 1 && depth < MAX_AUTO_OPEN_DEPTH;
  return (
    <PagedList
      items={children}
      renderItem={node => (node.kind === 'folder'
        ? <FolderRow folder={node} depth={depth} startsOpen={startsOpen} selection={selection} />
        : <FileRow index={node.index} name={node.name} size={node.size} depth={depth} selection={selection} />)}
    />
  );
}

function FolderRow({ folder, depth, startsOpen, selection }: FolderContentsProps & { startsOpen: boolean }) {
  const [isOpen, setIsOpen] = useState(startsOpen);
  return (
    <>
      <div className="flex items-center" style={indentation(depth)}>
        {selection && <WantedCheckbox label={folder.name} indexes={folder.fileIndexes} selection={selection} />}
        <button
          type="button"
          aria-expanded={isOpen}
          title={folder.name}
          onClick={() => setIsOpen(open => !open)}
          className={cn(ROW_CLASS, 'min-w-0 pl-2 hover:bg-accent hover:text-accent-foreground')}
        >
          <Chevron isOpen={isOpen} />
          <span className="min-w-0 flex-1 truncate font-medium">{folder.name}</span>
          <span className="shrink-0 text-muted-foreground">{formatCount(folder.fileCount, 'file')}</span>
          <SizeCell size={folder.size} />
        </button>
      </div>
      {isOpen && <FolderContents folder={folder} depth={depth + 1} selection={selection} />}
    </>
  );
}

interface FileRowProps {
  index: number;
  name: string;
  folderPath?: string;
  size: number;
  depth: number;
  selection?: FileTreeSelection;
}

function FileRow({ index, name, folderPath, size, depth, selection }: FileRowProps) {
  const path = folderPath ? `${folderPath}/${name}` : name;
  const Row = selection ? 'label' : 'div';
  return (
    <Row className={cn(ROW_CLASS, selection?.unwanted.has(index) && 'opacity-60')} style={indentation(depth)} title={path}>
      {selection && <WantedCheckbox label={path} indexes={[index]} selection={selection} />}
      <span className="flex w-3 shrink-0 justify-center">
        <span className="size-2 rounded-full" style={{ backgroundColor: categoryColor(categorizeFile(name)) }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        {folderPath && <span className="block truncate text-muted-foreground">{folderPath}</span>}
      </span>
      <SizeCell size={size} />
    </Row>
  );
}

interface WantedCheckboxProps {
  label: string;
  indexes: number[];
  selection: FileTreeSelection;
}

function WantedCheckbox({ label, indexes, selection: { unwanted, setWanted } }: WantedCheckboxProps) {
  const checkbox = useRef<HTMLInputElement>(null);
  const isEveryFileWanted = indexes.every(index => !unwanted.has(index));
  const isPartlyWanted = !isEveryFileWanted && indexes.some(index => !unwanted.has(index));

  useEffect(() => {
    if (checkbox.current) {
      checkbox.current.indeterminate = isPartlyWanted;
    }
  }, [isPartlyWanted]);

  return (
    <input
      ref={checkbox}
      type="checkbox"
      aria-label={label}
      checked={isEveryFileWanted}
      onChange={() => setWanted(indexes, !isEveryFileWanted)}
      className="size-3.5 shrink-0 accent-primary [color-scheme:light_dark]"
    />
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
  return { paddingLeft: BASE_INDENT_PX + Math.min(depth, MAX_INDENT_DEPTH) * INDENT_PX };
}
