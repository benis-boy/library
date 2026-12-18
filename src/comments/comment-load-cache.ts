import type { CommentId, CommentReactions, Thread } from './dataModel';

export type LoadedComments = {
  threads: Thread[];
  reactionsByCommentId: Record<CommentId, CommentReactions>;
};

export const commentLoadCache = new Map<string, { cachedAt: number; promise: Promise<LoadedComments> }>();
