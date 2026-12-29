import type { CommentOwner, ListedComment, ListedReply, OwnerInfo } from "@halo-dev/api-client";

export type CommentFilterMode = "all" | "pending";
export type CommentAuthorRole = "author" | "guest" | "user";

export interface CommentPendingSummary {
  pendingComments: number;
  pendingReplies: number;
  totalPending: number;
}

export interface VisitorDetailInfo {
  roleLabel: string;
  accountLabel?: string;
  accountValue?: string;
  website?: string;
  websiteSafe: boolean;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * Resolve display name for a comment or reply author.
 *
 * @example
 * resolveCommentAuthorName(item.owner, item.comment.spec.owner)
 */
export function resolveCommentAuthorName(owner?: OwnerInfo, specOwner?: CommentOwner): string {
  if (owner?.displayName) {
    return owner.displayName;
  }
  if (specOwner?.displayName) {
    return specOwner.displayName;
  }
  if (specOwner?.name) {
    return specOwner.name;
  }
  return "匿名用户";
}

/**
 * Determine the role badge type of a comment or reply author using Halo's explicit owner contract.
 */
export function resolveCommentAuthorRole(
  specOwner?: CommentOwner,
  momentOwnerName?: string
): CommentAuthorRole {
  if (!specOwner) {
    return "guest";
  }
  const isUserOwner = specOwner.kind === "User";
  if (isUserOwner && momentOwnerName && specOwner.name === momentOwnerName) {
    return "author";
  }
  if (specOwner.kind === "Email") {
    return "guest";
  }
  return "user";
}

/**
 * Check whether a URL uses an http or https scheme safe for rendering as an external link.
 */
export function isSafeHttpUrl(rawUrl?: string): boolean {
  if (!rawUrl) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Extract structured visitor/account metadata for the comment author popover.
 */
export function resolveVisitorDetails(
  specOwner?: CommentOwner,
  momentOwnerName?: string,
  ipAddress?: string,
  userAgent?: string
): VisitorDetailInfo {
  const role = resolveCommentAuthorRole(specOwner, momentOwnerName);
  let roleLabel = "已登录用户";
  if (role === "author") {
    roleLabel = "瞬间作者";
  } else if (role === "guest") {
    roleLabel = "访客";
  }

  const website = specOwner?.annotations?.["website"]?.trim() || undefined;
  const accountValue = specOwner?.name?.trim() || undefined;
  const isEmailKind = specOwner?.kind === "Email";

  return {
    roleLabel,
    accountLabel: accountValue ? (isEmailKind ? "邮箱" : "账号") : undefined,
    accountValue,
    website,
    websiteSafe: isSafeHttpUrl(website),
    ipAddress: ipAddress?.trim() || undefined,
    userAgent: userAgent?.trim() || undefined,
  };
}

/**
 * Sort comments so pinned comments (`spec.top === true`) stay at the top while preserving order.
 */
export function sortCommentsForThread(items: ListedComment[]): ListedComment[] {
  return [...items].sort((left, right) => {
    const leftTop = left.comment.spec.top ? 1 : 0;
    const rightTop = right.comment.spec.top ? 1 : 0;
    return rightTop - leftTop;
  });
}

/**
 * Count unapproved top-level comments and pending child replies across a comment list.
 */
export function countPendingInComments(items: ListedComment[]): CommentPendingSummary {
  let pendingComments = 0;
  let pendingReplies = 0;

  for (const item of items) {
    if (!item.comment.spec.approved) {
      pendingComments += 1;
    }
    const childPending = item.comment.status?.pendingReplyCount ?? 0;
    if (childPending > 0) {
      pendingReplies += childPending;
    }
  }

  return {
    pendingComments,
    pendingReplies,
    totalPending: pendingComments + pendingReplies,
  };
}

/**
 * Filter comments according to the active inline thread tab (`all` or `pending`).
 * In `pending` mode, keeps both unapproved comments and comments that contain pending replies.
 */
export function filterCommentsForThread(
  items: ListedComment[],
  mode: CommentFilterMode
): ListedComment[] {
  if (mode === "all") {
    return items;
  }
  return items.filter((item) => {
    const commentPending = !item.comment.spec.approved;
    const hasPendingReplies = (item.comment.status?.pendingReplyCount ?? 0) > 0;
    return commentPending || hasPendingReplies;
  });
}

/**
 * Locate the quoted reply referenced by `reply.spec.quoteReply` within sibling replies.
 */
export function findQuotedReply(
  reply: ListedReply,
  replies?: ListedReply[]
): ListedReply | undefined {
  const quoteName = reply.reply.spec.quoteReply;
  if (!quoteName || !replies || replies.length === 0) {
    return undefined;
  }
  return replies.find((candidate) => candidate.reply.metadata.name === quoteName);
}
