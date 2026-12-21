import { useState } from 'react';
import { type TorrentFileSelection } from '../../models/torrent';
import { Button } from '../components/ui/button';
import { Toggle } from '../components/ui/toggle';
import { EditableComboBox, FormFrame, SubmitError } from './FormFrame';
import { moveToFront } from '../lib/utils';
import { useEditableOptions, useSubmission } from '../lib/form-hooks';
import { submitTorrent, type AddTorrentRequest, type PopupData } from '../popup-data';

// The form only mounts once the data exists, so every field can be initialised
// straight from it and no value is ever asserted non-null.
export function AddTorrentForm({ data, fileSelection }: { data: PopupData; fileSelection?: TorrentFileSelection }) {
  const options = useTorrentOptions(data);
  const { submitting, submitError, submit } = useSubmission(
    'Failed adding the torrent',
    () => submitTorrent({ ...options.toRequest(), fileSelection }),
  );

  return (
    <FormFrame title="Remote Torrent Adder" subtitle={data.torrent.name}>
      <ComboBoxFields data={data} options={options} />
      <ToggleFields data={data} options={options} />
      <SubmitError message={submitError} />
      <Button onClick={() => void submit()} disabled={submitting} className="w-full">
        {submitting ? 'Adding…' : 'Add Torrent'}
      </Button>
    </FormFrame>
  );
}

type TorrentOptions = ReturnType<typeof useTorrentOptions>;

function useTorrentOptions(data: PopupData) {
  const labels = useEditableOptions(data.initial.label, data.labelOptions);
  const directories = useEditableOptions(data.initial.directory, data.directoryOptions);
  const [paused, setPaused] = useState(data.initial.paused);
  const [clientSpecific, setClientSpecific] = useState(data.clientSpecific.initial);
  const toRequest = (): AddTorrentRequest => ({
    webUiId: data.webUiSettings.id,
    label: labels.value,
    directory: directories.value,
    paused,
    clientSpecific,
    // Whatever was just used moves to the front, so it is offered first next time.
    labelOptions: moveToFront(labels.value, labels.options),
    directoryOptions: moveToFront(directories.value, directories.options),
  });
  return { labels, directories, paused, setPaused, clientSpecific, setClientSpecific, toRequest };
}

interface FieldsProps {
  data: PopupData;
  options: TorrentOptions;
}

function ComboBoxFields({ data, options }: FieldsProps) {
  return (
    <>
      {data.supports.label && (
        <EditableComboBox label="Label" field={options.labels} rainbowOutline={data.auto.label}
          placeholder="Select or type label..." />
      )}
      {data.supports.directory && (
        <EditableComboBox label="Directory" field={options.directories} rainbowOutline={data.auto.directory}
          placeholder="Select or type directory..." />
      )}
    </>
  );
}

function ToggleFields({ data, options }: FieldsProps) {
  return (
    <>
      {data.supports.paused && (
        <Toggle label="Start Paused" checked={options.paused} onChange={options.setPaused} />
      )}
      {data.clientSpecific.descriptors.map(descriptor => (
        <Toggle
          key={descriptor.key}
          label={descriptor.label}
          checked={options.clientSpecific[descriptor.key] ?? descriptor.default}
          onChange={value => options.setClientSpecific(previous => ({ ...previous, [descriptor.key]: value }))}
        />
      ))}
    </>
  );
}
