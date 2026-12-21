import { useEffect, useMemo, useState } from 'react';
import { readDetailsTorrent } from '../../../util/buffered-torrent';
import { summarizeCategories } from '../../../util/file-types';
import { formatBytes } from '../../../util/format';
import { buildTorrentDetails, type TorrentDetails } from '../../../util/torrent-details';
import { cn, errorMessage } from '../../lib/utils';
import Notice from '../Notice';
import { ContentBar } from './ContentBar';
import { FileTree } from './FileTree';
import { InfoList } from './InfoList';

type LoadState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; details: TorrentDetails };

type DetailsTab = 'files' | 'info';

const TAB_LABELS: Record<DetailsTab, string> = { files: 'Files', info: 'Info' };
const TABS: DetailsTab[] = ['files', 'info'];
const PANEL_ID = 'details-panel';

export default function TorrentDetailsView() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadTorrentDetails()
      .then(details => {
        if (cancelled) return;
        setState(details ? { status: 'ready', details } : { status: 'empty' });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Failed loading the torrent details', error);
        setState({ status: 'failed', message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return <Notice title="Torrent details">Loading…</Notice>;
  }
  if (state.status === 'empty') {
    return <Notice title="Nothing to show">Right-click a torrent or magnet link and choose “View torrent details”.</Notice>;
  }
  if (state.status === 'failed') {
    return <Notice title="Could not read the torrent" tone="error">{state.message}</Notice>;
  }
  return state.details.isMagnet
    ? <MagnetDetails details={state.details} />
    : <FileDetails details={state.details} />;
}

async function loadTorrentDetails(): Promise<TorrentDetails | null> {
  const torrent = await readDetailsTorrent();
  return torrent ? buildTorrentDetails(torrent) : null;
}

function FileDetails({ details }: { details: TorrentDetails }) {
  const [tab, setTab] = useState<DetailsTab>('files');
  const shares = useMemo(() => summarizeCategories(details.files), [details.files]);

  return (
    <div className="details-frame h-[540px] w-[400px]">
      <main className="fixed inset-0 flex flex-col gap-3 bg-background p-4">
        <Header details={details} />
        <StatTiles details={details} />
        <ContentBar shares={shares} />
        <TabBar selected={tab} onSelect={setTab} />
        <div
          role="tabpanel"
          id={PANEL_ID}
          aria-labelledby={tabElementId(tab)}
          className={cn('min-h-0 flex-1 rounded-lg border border-border bg-card p-2', tab === 'info' && 'overflow-y-auto p-3')}
        >
          {tab === 'files' ? <FileTree files={details.files} /> : <InfoList details={details} />}
        </div>
      </main>
    </div>
  );
}

function MagnetDetails({ details }: { details: TorrentDetails }) {
  return (
    <main className="w-[400px] min-w-full space-y-3 bg-background p-4">
      <Header details={details} />
      {details.totalSize !== null && (
        <div className="flex gap-2">
          <StatTile label="Total size" value={formatBytes(details.totalSize)} />
        </div>
      )}
      <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        Magnet links don’t include a file list. Your client gets it from other peers once the torrent is added.
      </p>
      <div className="rounded-lg border border-border bg-card p-3">
        <InfoList details={details} />
      </div>
    </main>
  );
}

function Header({ details }: { details: TorrentDetails }) {
  return (
    <header className="space-y-1.5">
      <h1 title={details.name} className="line-clamp-2 text-base font-bold leading-snug wrap-anywhere text-foreground">
        {details.name}
      </h1>
      <Badges labels={badgeLabels(details)} />
    </header>
  );
}

function Badges({ labels }: { labels: string[] }) {
  if (labels.length === 0) return <></>;
  return (
    <ul className="flex gap-1.5">
      {labels.map(label => (
        <li key={label} className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] leading-4 font-medium text-secondary-foreground">
          {label}
        </li>
      ))}
    </ul>
  );
}

function badgeLabels({ isMagnet, isPrivate, infoHashes }: TorrentDetails): string[] {
  const version = infoHashes.v2 && (infoHashes.v1 ? 'Hybrid v1/v2' : 'BitTorrent v2');
  return [isMagnet && 'Magnet link', isPrivate && 'Private', version].filter(label => typeof label === 'string');
}

function StatTiles({ details: { totalSize, files, pieces } }: { details: TorrentDetails }) {
  return (
    <div className="flex gap-2">
      <StatTile label="Total size" value={formatBytes(totalSize ?? 0)} />
      <StatTile label="Files" value={files.length.toLocaleString()} />
      {pieces && (
        <StatTile label="Pieces" value={pieces.count.toLocaleString()} detail={`× ${formatBytes(pieces.length)}`} />
      )}
    </div>
  );
}

function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex-auto rounded-lg border border-border bg-card px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex items-baseline gap-x-1 whitespace-nowrap">
        <span className="text-base font-semibold text-foreground">{value}</span>
        {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
      </div>
    </div>
  );
}

function tabElementId(tab: DetailsTab): string {
  return `details-tab-${tab}`;
}

function TabBar({ selected, onSelect }: { selected: DetailsTab; onSelect: (tab: DetailsTab) => void }) {
  return (
    <div role="tablist" aria-label="Torrent details" className="flex shrink-0 rounded-lg border border-border bg-muted p-1">
      {TABS.map(tab => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={tabElementId(tab)}
          aria-selected={tab === selected}
          aria-controls={PANEL_ID}
          onClick={() => onSelect(tab)}
          className={cn(
            'flex-1 rounded-md px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
            tab === selected && 'bg-background text-foreground shadow-sm',
          )}
        >
          {TAB_LABELS[tab]}
        </button>
      ))}
    </div>
  );
}
