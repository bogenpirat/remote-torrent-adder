import { type CategoryShare } from '../../../util/file-types';
import { formatBytes, formatCount } from '../../../util/format';
import { CATEGORY_LABELS, categoryColor } from './categories';

export function ContentBar({ shares }: { shares: CategoryShare[] }) {
  const sizedShares = shares.filter(share => share.size > 0);
  if (sizedShares.length === 0) return <></>;

  return (
    <div className="space-y-1.5">
      <div role="img" aria-label={`Content by type: ${sizedShares.map(describeShare).join('; ')}`} className="flex gap-0.5">
        {sizedShares.map(share => (
          <div
            key={share.category}
            title={describeShare(share)}
            className="group min-w-1 basis-0 py-1"
            style={{ flexGrow: share.size }}
          >
            <div
              className="h-2 group-first:rounded-l-full group-last:rounded-r-full"
              style={{ backgroundColor: categoryColor(share.category) }}
            />
          </div>
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {sizedShares.map(share => (
          <li key={share.category} title={describeShare(share)} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: categoryColor(share.category) }} />
            <span className="text-foreground">{CATEGORY_LABELS[share.category]}</span>
            <span className="text-muted-foreground">{formatBytes(share.size)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function describeShare(share: CategoryShare): string {
  return `${CATEGORY_LABELS[share.category]}, ${formatBytes(share.size)} in ${formatCount(share.fileCount, 'file')}`;
}
