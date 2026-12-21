import { useEffect, useState } from 'react';
import Notice from './Notice';
import WebUiPickerView from './WebUiPickerView';
import PageLinksView from './PageLinksView';
import SetLabelView from './SetLabelView';
import TorrentDetailsView from './details/TorrentDetailsView';
import PartialAddView from './PartialAddView';
import { AddTorrentForm } from './AddTorrentForm';
import { errorMessage } from '../lib/utils';
import { loadPopupData, type PopupData } from '../popup-data';

type LoadState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; data: PopupData };

export default function Home() {
  const mode = new URLSearchParams(window.location.search).get('mode');
  if (mode === 'picker') {
    return <WebUiPickerView />;
  }
  if (mode === 'links') {
    return <PageLinksView />;
  }
  if (mode === 'label') {
    return <SetLabelView />;
  }
  if (mode === 'details') {
    return <TorrentDetailsView />;
  }
  if (mode === 'partial') {
    return <PartialAddView />;
  }

  return <BufferedTorrentForm />;
}

function BufferedTorrentForm() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadPopupData()
      .then(data => {
        if (cancelled) return;
        setState(data ? { status: 'ready', data } : { status: 'empty' });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Failed loading the pending torrent', error);
        setState({ status: 'failed', message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return <Notice title="Remote Torrent Adder">Loading…</Notice>;
  }
  if (state.status === 'empty') {
    return <Notice title="Nothing to add">No torrent is waiting to be added.</Notice>;
  }
  if (state.status === 'failed') {
    return <Notice title="Could not load the torrent" tone="error">{state.message}</Notice>;
  }
  return <AddTorrentForm data={state.data} />;
}
