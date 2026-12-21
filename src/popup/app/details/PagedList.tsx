import { useState } from 'react';

const PAGE_SIZE = 200;

interface PagedListProps<T> {
  items: T[];
  renderItem: (item: T) => React.ReactNode;
  className?: string;
}

export function PagedList<T>({ items, renderItem, className }: PagedListProps<T>) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const hiddenCount = items.length - visibleCount;

  return (
    <ul className={className}>
      {items.slice(0, visibleCount).map((item, index) => (
        <li key={index}>{renderItem(item)}</li>
      ))}
      {hiddenCount > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setVisibleCount(count => count + PAGE_SIZE)}
            className="w-full rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          >
            Show more ({hiddenCount.toLocaleString()} left)
          </button>
        </li>
      )}
    </ul>
  );
}
