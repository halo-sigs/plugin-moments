import type { FollowUpRequest, MomentFollowUp, UpdateFollowUpRequest } from "@/api/generated";

export const MAX_FOLLOW_UP_HTML_LENGTH = 65535;

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Escapes HTML special characters in plain text.
 *
 * @example
 * escapeHtml("a < b & c") // "a &lt; b &amp; c"
 *
 * @param text plain-text input
 * @returns escaped HTML string
 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] || char);
}

/**
 * Converts a legacy plain-text follow-up into paragraph HTML suitable for loading into TextEditor.
 *
 * @example
 * plainTextToFollowUpHtml("第一行\n第二行") // "<p>第一行</p><p>第二行</p>"
 *
 * @param text plain-text follow-up content
 * @returns paragraph-wrapped HTML string
 */
export function plainTextToFollowUpHtml(text: string): string {
  if (!text) {
    return "";
  }
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

/**
 * Resolves the initial HTML to load into the follow-up editor.
 * Prefers the stored HTML field and falls back to escaped paragraph HTML for legacy plain-text records.
 *
 * @example
 * resolveFollowUpInitialHtml({ content: "旧内容" }) // "<p>旧内容</p>"
 *
 * @param followUp existing follow-up item
 * @returns initial HTML for the rich-text editor
 */
export function resolveFollowUpInitialHtml(
  followUp: Pick<MomentFollowUp, "content" | "html">
): string {
  if (followUp.html && followUp.html.trim()) {
    return followUp.html;
  }
  return plainTextToFollowUpHtml(followUp.content || "");
}

/**
 * Resolves a single-line plain-text summary for displaying a follow-up in collapsed state.
 * Uses the server-extracted plain text and falls back to a media label for media-only HTML.
 *
 * @example
 * getFollowUpSummaryText({ content: "", html: '<p><img src="/a.png"></p>' }) // "[媒体内容]"
 *
 * @param followUp follow-up item to summarize
 * @returns single-line summary text
 */
export function getFollowUpSummaryText(
  followUp: Pick<MomentFollowUp, "content" | "html"> | undefined
): string {
  if (!followUp) {
    return "";
  }
  const plainText = followUp.content?.trim();
  if (plainText) {
    return plainText;
  }
  if (followUp.html?.trim()) {
    return "[媒体内容]";
  }
  return "";
}

export interface AppendPayloadOptions {
  currentHtml: string;
  isEditorEmpty: boolean;
  time: Date | null;
  now?: number;
}

/**
 * Checks whether the current append editor state is non-empty and structurally valid without
 * depending on wall-clock time. Suitable for reactive button disabled states.
 *
 * @example
 * isFollowUpAppendValid({ currentHtml: "<p>进展</p>", isEditorEmpty: false, time: null }) // true
 *
 * @param options current editor HTML, empty state, and optional publication time
 * @returns true when the append form can be submitted
 */
export function isFollowUpAppendValid(options: Omit<AppendPayloadOptions, "now">): boolean {
  if (options.isEditorEmpty) {
    return false;
  }
  const trimmedHtml = options.currentHtml.trim();
  if (!trimmedHtml || trimmedHtml.length > MAX_FOLLOW_UP_HTML_LENGTH) {
    return false;
  }
  if (options.time !== null && !Number.isFinite(options.time.getTime())) {
    return false;
  }
  return true;
}

/**
 * Builds the request payload for appending a rich-text follow-up, returning undefined if invalid.
 *
 * @example
 * buildFollowUpAppendPayload({ currentHtml: "<p>进展</p>", isEditorEmpty: false, time: null })
 *
 * @param options current editor HTML, empty state, and optional publication time
 * @returns validated {@link FollowUpRequest} or undefined
 */
export function buildFollowUpAppendPayload(
  options: AppendPayloadOptions
): FollowUpRequest | undefined {
  if (!isFollowUpAppendValid(options)) {
    return undefined;
  }
  const trimmedHtml = options.currentHtml.trim();
  if (options.time === null) {
    return { html: trimmedHtml };
  }
  const now = options.now ?? Date.now();
  const timeMs = options.time.getTime();
  if (timeMs > now) {
    return undefined;
  }
  return {
    html: trimmedHtml,
    createdAt: options.time.toISOString(),
  };
}

export interface UpdatePatchOptions {
  baselineHtml: string;
  currentHtml: string;
  isEditorEmpty: boolean;
  originalCreatedAt?: string;
  time: Date | null;
  now?: number;
}

function parseTimestamp(value: string | undefined): number {
  if (!value) {
    return Number.NaN;
  }
  return Date.parse(value);
}

/**
 * Checks whether an edit form has valid, non-empty changes to HTML or publication time without
 * depending on wall-clock time. Suitable for reactive button disabled states.
 *
 * @example
 * hasFollowUpEditChanges({
 *   baselineHtml: "<p>旧</p>",
 *   currentHtml: "<p>新</p>",
 *   isEditorEmpty: false,
 *   originalCreatedAt: "2026-12-30T10:00:00.000Z",
 *   time: new Date("2026-12-30T10:00:00.000Z"),
 * }) // true
 *
 * @param options baseline/current HTML, empty state, and original/current publication time
 * @returns true when there is at least one valid change to submit
 */
export function hasFollowUpEditChanges(options: Omit<UpdatePatchOptions, "now">): boolean {
  if (options.isEditorEmpty) {
    return false;
  }
  const trimmedHtml = options.currentHtml.trim();
  if (!trimmedHtml || trimmedHtml.length > MAX_FOLLOW_UP_HTML_LENGTH) {
    return false;
  }
  const htmlChanged =
    options.currentHtml !== options.baselineHtml && trimmedHtml !== options.baselineHtml.trim();
  const originalMs = parseTimestamp(options.originalCreatedAt);
  if (options.time === null) {
    return htmlChanged || Number.isFinite(originalMs);
  }
  const timeMs = options.time.getTime();
  if (!Number.isFinite(timeMs)) {
    return false;
  }
  const timeChanged = !Number.isFinite(originalMs) || timeMs !== originalMs;
  return htmlChanged || timeChanged;
}

/**
 * Computes a minimal partial update payload for editing an existing follow-up.
 * Only changed fields are included; clearing an existing timestamp stamps the current time.
 *
 * @example
 * buildFollowUpUpdatePatch({
 *   baselineHtml: "<p>旧</p>",
 *   currentHtml: "<p>新</p>",
 *   isEditorEmpty: false,
 *   originalCreatedAt: "2026-12-30T10:00:00.000Z",
 *   time: new Date("2026-12-30T10:00:00.000Z"),
 * }) // { html: "<p>新</p>" }
 *
 * @param options baseline/current HTML, empty state, and original/current publication time
 * @returns validated {@link UpdateFollowUpRequest} or undefined when nothing valid changed
 */
export function buildFollowUpUpdatePatch(
  options: UpdatePatchOptions
): UpdateFollowUpRequest | undefined {
  if (!hasFollowUpEditChanges(options)) {
    return undefined;
  }
  const trimmedHtml = options.currentHtml.trim();
  const patch: UpdateFollowUpRequest = {};
  const htmlChanged =
    options.currentHtml !== options.baselineHtml && trimmedHtml !== options.baselineHtml.trim();
  if (htmlChanged) {
    patch.html = trimmedHtml;
  }
  const now = options.now ?? Date.now();
  const originalMs = parseTimestamp(options.originalCreatedAt);
  if (options.time === null) {
    if (Number.isFinite(originalMs)) {
      patch.createdAt = new Date(now).toISOString();
    }
  } else {
    const timeMs = options.time.getTime();
    const timeChanged = !Number.isFinite(originalMs) || timeMs !== originalMs;
    if (timeChanged) {
      if (timeMs > now) {
        return undefined;
      }
      patch.createdAt = options.time.toISOString();
    }
  }
  if (!patch.html && !patch.createdAt) {
    return undefined;
  }
  return patch;
}

export interface MergeMainTagsOptions {
  existingTags?: Iterable<string> | null;
  previousMainTags: Iterable<string>;
  nextMainTags: Iterable<string>;
  followUpTags: Iterable<string>;
}

/**
 * Merges moment tags when saving main-content edits without dropping manually assigned tags or
 * concurrently appended follow-up tags.
 *
 * @example
 * mergeMomentTagsOnMainEdit({
 *   existingTags: ["手动", "旧正文", "后续标签"],
 *   previousMainTags: ["旧正文"],
 *   nextMainTags: ["新正文"],
 *   followUpTags: ["后续标签"],
 * }) // ["手动", "后续标签", "新正文"]
 *
 * @param options existing tags, previous/next main content tags, and latest follow-up tags
 * @returns deduplicated tag list preserving manual and follow-up tags
 */
export function mergeMomentTagsOnMainEdit(options: MergeMainTagsOptions): string[] {
  const nextMainSet = new Set(options.nextMainTags);
  const followUpSet = new Set(options.followUpTags);
  const merged = new Set<string>(options.existingTags || []);
  for (const prevTag of options.previousMainTags) {
    if (!nextMainSet.has(prevTag) && !followUpSet.has(prevTag)) {
      merged.delete(prevTag);
    }
  }
  for (const tag of nextMainSet) {
    merged.add(tag);
  }
  for (const tag of followUpSet) {
    merged.add(tag);
  }
  return Array.from(merged);
}
