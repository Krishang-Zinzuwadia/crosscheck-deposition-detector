import type { ContradictionType } from '@/engine/types';

/*
 * Type colours appear only on the type label and on quote highlights, and
 * always next to the type's name, so colour is never the only signal.
 */

/** Text colour for a finding type's label. */
export const TYPE_TEXT: Record<ContradictionType, string> = {
  DIRECT: 'text-direct',
  INFERENTIAL: 'text-inferential',
  FALSE_POSITIVE: 'text-dismissed',
};

/** Muted tint plus a thin underline: quotes on findings and unselected transcript passages. */
export const TYPE_WASH: Record<ContradictionType, string> = {
  DIRECT: 'bg-direct/15 underline decoration-1 decoration-direct/70',
  INFERENTIAL: 'bg-inferential/15 underline decoration-1 decoration-inferential/70',
  FALSE_POSITIVE: 'bg-dismissed/15 underline decoration-1 decoration-dismissed/70',
};

/** Stronger tint and underline for the selected finding's passages in the transcript. */
export const TYPE_MARK: Record<ContradictionType, string> = {
  DIRECT: 'bg-direct/30 underline decoration-2 decoration-direct',
  INFERENTIAL: 'bg-inferential/30 underline decoration-2 decoration-inferential',
  FALSE_POSITIVE: 'bg-dismissed/30 underline decoration-2 decoration-dismissed',
};

export const TYPE_HOVER: Record<ContradictionType, string> = {
  DIRECT: 'hover:bg-direct/25',
  INFERENTIAL: 'hover:bg-inferential/25',
  FALSE_POSITIVE: 'hover:bg-dismissed/25',
};

export const TYPE_SWATCH: Record<ContradictionType, string> = {
  DIRECT: 'bg-direct/30 border-b-2 border-direct',
  INFERENTIAL: 'bg-inferential/30 border-b-2 border-inferential',
  FALSE_POSITIVE: 'bg-dismissed/30 border-b-2 border-dismissed',
};
