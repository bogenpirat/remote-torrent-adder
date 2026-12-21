import { useEffect, useState } from 'react';
import { type TorrentFileSelection } from '../../models/torrent';
import { buildFileSelection, canSelectFiles } from '../../util/file-selection';
import { formatBytes } from '../../util/format';
import { buildTorrentDetails, type TorrentDetails } from '../../util/torrent-details';
import { Button } from '../components/ui/button';
import { useSubmission } from '../lib/form-hooks';
import { errorMessage } from '../lib/utils';
import { loadPopupData, submitTorrentWithDefaults, type PopupData } from '../popup-data';
import { AddTorrentForm } from './AddTorrentForm';
import { FileTree } from './details/FileTree';
import { SubmitError } from './FormFrame';
import Notice from './Notice';

interface PartialAdd {
  data: PopupData;
  details: TorrentDetails;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; partialAdd: PartialAdd };

export default function PartialAddView() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadPartialAdd()
      .then(partialAdd => {
        if (cancelled) return;
        setState(partialAdd ? { status: 'ready', partialAdd } : { status: 'empty' });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Failed loading the torrent for a partial add', error);
        setState({ status: 'failed', message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return <Notice title="Add partially">Loading…</Notice>;
  }
  if (state.status === 'empty') {
    return <Notice title="Nothing to add">No torrent is waiting to be added.</Notice>;
  }
  if (state.status === 'failed') {
    return <Notice title="Could not read the torrent" tone="error">{state.message}</Notice>;
  }
  if (!canSelectFiles(state.partialAdd.details)) {
    return <Notice title="Can’t pick files" tone="error">Magnet links and BitTorrent v2-only torrents can’t be added partially.</Notice>;
  }
  return <PartialAddSteps {...state.partialAdd} />;
}

async function loadPartialAdd(): Promise<PartialAdd | null> {
  const data = await loadPopupData();
  return data ? { data, details: await buildTorrentDetails(data.torrent) } : null;
}

function PartialAddSteps({ data, details }: PartialAdd) {
  const [confirmed, setConfirmed] = useState<{ fileSelection?: TorrentFileSelection } | null>(null);
  if (confirmed) {
    return <AddTorrentForm data={data} fileSelection={confirmed.fileSelection} />;
  }
  return <FileSelector data={data} details={details} onContinue={fileSelection => setConfirmed({ fileSelection })} />;
}

interface FileSelectorProps extends PartialAdd {
  onContinue: (fileSelection?: TorrentFileSelection) => void;
}

function FileSelector({ data, details, onContinue }: FileSelectorProps) {
  const [unwanted, setUnwanted] = useState<ReadonlySet<number>>(new Set());
  const { submitting, submitError, submit } = useSubmission(
    'Failed adding the torrent',
    () => submitTorrentWithDefaults(data, buildFileSelection(details, unwanted)),
  );
  const asksForOptions = data.webUiSettings.showPerTorrentConfigSelector;
  const wantedFiles = details.files.filter(file => !unwanted.has(file.index));
  const wantedSize = wantedFiles.reduce((total, file) => total + file.size, 0);

  const setWanted = (indexes: number[], wanted: boolean) => {
    setUnwanted(previous => {
      const next = new Set(previous);
      indexes.forEach(index => (wanted ? next.delete(index) : next.add(index)));
      return next;
    });
  };

  return (
    <div className="details-frame h-[540px] w-[400px]">
      <main className="fixed inset-0 flex flex-col gap-3 bg-background p-4">
        <header>
          <h1 title={details.name} className="line-clamp-2 text-base font-bold leading-snug wrap-anywhere text-foreground">
            {details.name}
          </h1>
          <p className="mt-1 truncate text-xs text-muted-foreground">Choose the files to add to {data.webUiSettings.name || 'your client'}</p>
        </header>
        <div className="min-h-0 flex-1 rounded-lg border border-border bg-card p-2">
          <FileTree files={details.files} selection={{ unwanted, setWanted }} />
        </div>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {wantedFiles.length.toLocaleString()} of {details.files.length.toLocaleString()} selected, {formatBytes(wantedSize)}
        </p>
        <SubmitError message={submitError} />
        <Button
          onClick={() => (asksForOptions ? onContinue(buildFileSelection(details, unwanted)) : void submit())}
          disabled={submitting || wantedFiles.length === 0}
          className="w-full shrink-0"
        >
          {submitLabel(submitting, asksForOptions)}
        </Button>
      </main>
    </div>
  );
}

function submitLabel(submitting: boolean, asksForOptions: boolean): string {
  if (submitting) {
    return 'Adding…';
  }
  return asksForOptions ? 'Continue' : 'Add Torrent';
}
