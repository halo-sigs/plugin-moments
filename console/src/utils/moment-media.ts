import type { MomentMedia, MomentMediaTypeEnum } from "@/api/generated";
import type { Attachment } from "@halo-dev/api-client";
import type { AttachmentLike } from "@halo-dev/ui-shared";

export const MAX_MOMENT_MEDIA_COUNT = 9;

export const SUPPORT_IMAGE_TYPES: readonly string[] = [
  "image/apng",
  "image/avif",
  "image/bmp",
  "image/gif",
  "image/x-icon",
  "image/jpg",
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/tiff",
  "image/webp",
];

export const SUPPORT_VIDEO_TYPES: readonly string[] = ["video/*"];
export const SUPPORT_AUDIO_TYPES: readonly string[] = ["audio/*"];

export const MOMENT_MEDIA_ACCEPTS: readonly string[] = [
  ...SUPPORT_IMAGE_TYPES,
  ...SUPPORT_VIDEO_TYPES,
  ...SUPPORT_AUDIO_TYPES,
];

export const MOMENT_MEDIA_INPUT_ACCEPT = MOMENT_MEDIA_ACCEPTS.join(",");

const MEDIUM_TYPE_BY_PREFIX: Readonly<Record<string, MomentMediaTypeEnum>> = {
  image: "PHOTO",
  video: "VIDEO",
  audio: "AUDIO",
};

const EXTENSION_MIME_MAP: Readonly<Record<string, string>> = {
  apng: "image/apng",
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
  webp: "image/webp",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  ogv: "video/ogg",
  webm: "video/webm",
  aac: "audio/aac",
  flac: "audio/flac",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
};

export interface ResolvedMomentMediaType {
  type: MomentMediaTypeEnum;
  originType: string;
}

export interface SelectableMediaFile {
  file: File;
  type: MomentMediaTypeEnum;
  originType: string;
}

export interface FilteredSelectableFiles {
  accepted: SelectableMediaFile[];
  unsupportedCount: number;
  overflowCount: number;
}

export function inferMimeTypeFromFilename(filename?: string): string | undefined {
  if (!filename) {
    return undefined;
  }
  const dotIndex = filename.lastIndexOf(".");
  if (dotIndex < 0 || dotIndex === filename.length - 1) {
    return undefined;
  }
  const ext = filename.slice(dotIndex + 1).toLowerCase();
  return EXTENSION_MIME_MAP[ext];
}

export function resolveMomentMediaType(
  mimeType?: string,
  filename?: string
): ResolvedMomentMediaType | null {
  const normalizedMime = mimeType?.split(";")[0]?.trim().toLowerCase() || "";
  const candidateMime =
    normalizedMime && normalizedMime !== "application/octet-stream"
      ? normalizedMime
      : inferMimeTypeFromFilename(filename) || "";

  if (!candidateMime) {
    return null;
  }

  const prefix = candidateMime.split("/")[0];
  const mediaType = MEDIUM_TYPE_BY_PREFIX[prefix];
  if (!mediaType) {
    return null;
  }

  return {
    type: mediaType,
    originType: candidateMime,
  };
}

export function attachmentToMomentMedia(
  attachment: Attachment,
  fallbackFile?: Pick<File, "type" | "name">
): MomentMedia | null {
  const url = attachment.status?.permalink?.trim();
  if (!url) {
    return null;
  }

  const resolved =
    resolveMomentMediaType(attachment.spec?.mediaType, attachment.spec?.displayName) ||
    resolveMomentMediaType(fallbackFile?.type, fallbackFile?.name);

  if (!resolved) {
    return null;
  }

  return {
    type: resolved.type,
    url,
    originType: resolved.originType,
  };
}

export function attachmentLikeToMomentMedia(attachment: AttachmentLike): MomentMedia | null {
  if (typeof attachment === "string") {
    return null;
  }
  if ("spec" in attachment) {
    return attachmentToMomentMedia(attachment);
  }
  if ("url" in attachment && attachment.url) {
    const mediaType = "mediaType" in attachment ? attachment.mediaType : undefined;
    const resolved = resolveMomentMediaType(mediaType, attachment.url);
    if (!resolved) {
      return null;
    }
    return {
      type: resolved.type,
      url: attachment.url,
      originType: resolved.originType,
    };
  }
  return null;
}

export function filterSelectableFiles(
  files: readonly File[],
  currentCount: number,
  maxCount: number = MAX_MOMENT_MEDIA_COUNT
): FilteredSelectableFiles {
  const validFiles: SelectableMediaFile[] = [];
  let unsupportedCount = 0;

  for (const file of files) {
    const resolved = resolveMomentMediaType(file.type, file.name);
    if (!resolved) {
      unsupportedCount++;
      continue;
    }
    validFiles.push({
      file,
      type: resolved.type,
      originType: resolved.originType,
    });
  }

  const remainingSlots = Math.max(0, maxCount - currentCount);
  const accepted = validFiles.slice(0, remainingSlots);
  const overflowCount = Math.max(0, validFiles.length - accepted.length);

  return {
    accepted,
    unsupportedCount,
    overflowCount,
  };
}

export function extractUploadErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const maybeAxiosError = error as {
      response?: {
        data?: {
          detail?: string;
          title?: string;
          message?: string;
        };
      };
      message?: string;
    };
    const responseMessage =
      maybeAxiosError.response?.data?.detail ||
      maybeAxiosError.response?.data?.title ||
      maybeAxiosError.response?.data?.message;
    if (typeof responseMessage === "string" && responseMessage.trim()) {
      return responseMessage.trim();
    }
    if (typeof maybeAxiosError.message === "string" && maybeAxiosError.message.trim()) {
      return maybeAxiosError.message.trim();
    }
  }
  return "上传失败";
}

export function reorderList<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
