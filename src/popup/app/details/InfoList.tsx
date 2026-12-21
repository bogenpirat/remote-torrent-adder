import { useState } from 'react';
import { formatDateTime } from '../../../util/format';
import { type TorrentDetails } from '../../../util/torrent-details';
import { PagedList } from './PagedList';

export function InfoList({ details }: { details: TorrentDetails }) {
  const { infoHashes, trackers, webSeeds, createdAt, createdBy, source, comment } = details;
  return (
    <dl className="space-y-3 text-xs">
      {infoHashes.v1 && <HashEntry label="Info hash" hash={infoHashes.v1} />}
      {infoHashes.v2 && <HashEntry label="Info hash (v2)" hash={infoHashes.v2} />}
      <UrlEntry label="Trackers" urls={trackers} />
      {webSeeds.length > 0 && <UrlEntry label="Web seeds" urls={webSeeds} />}
      {createdAt && <Entry label="Created">{formatDateTime(createdAt)}</Entry>}
      {createdBy && <Entry label="Created by">{createdBy}</Entry>}
      {source && <Entry label="Source">{source}</Entry>}
      {comment && <Entry label="Comment"><span className="whitespace-pre-wrap">{comment}</span></Entry>}
    </dl>
  );
}

function Entry({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 wrap-anywhere text-foreground">{children}</dd>
    </div>
  );
}

function UrlEntry({ label, urls }: { label: string; urls: string[] }) {
  return (
    <Entry label={urls.length > 1 ? `${label} (${urls.length.toLocaleString()})` : label}>
      {urls.length > 0 ? <PagedList items={urls} renderItem={url => url} className="space-y-0.5" /> : 'None listed'}
    </Entry>
  );
}

function HashEntry({ label, hash }: { label: string; hash: string }) {
  return (
    <Entry label={label}>
      <span className="flex items-start gap-2">
        <code className="min-w-0 flex-1 font-mono">{hash}</code>
        <CopyButton label={`Copy ${label.toLowerCase()}`} text={hash} />
      </span>
    </Entry>
  );
}

const COPY_LABELS = { idle: 'Copy', copied: 'Copied', failed: 'Failed' } as const;

function CopyButton({ label, text }: { label: string; text: string }) {
  const [status, setStatus] = useState<keyof typeof COPY_LABELS>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch (error: unknown) {
      console.error('Failed copying to the clipboard', error);
      setStatus('failed');
    }
  };
  return (
    <button
      type="button"
      aria-label={status === 'idle' ? label : COPY_LABELS[status]}
      onClick={() => void copy()}
      className="shrink-0 rounded-md border border-border px-2 py-0.5 font-medium hover:bg-accent hover:text-accent-foreground"
    >
      {COPY_LABELS[status]}
    </button>
  );
}
