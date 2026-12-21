import { type FileCategory } from '../../../util/file-types';

export const CATEGORY_LABELS: Record<FileCategory, string> = {
  video: 'Video',
  audio: 'Audio',
  images: 'Images',
  documents: 'Documents',
  archives: 'Archives',
  programs: 'Programs',
  other: 'Other',
};

export function categoryColor(category: FileCategory): string {
  return `var(--category-${category})`;
}
