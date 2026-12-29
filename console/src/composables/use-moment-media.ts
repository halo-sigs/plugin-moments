import type { MomentMedia, MomentMediaTypeEnum } from "@/api/generated";
import {
  MAX_MOMENT_MEDIA_COUNT,
  attachmentLikeToMomentMedia,
  attachmentToMomentMedia,
  extractUploadErrorMessage,
  filterSelectableFiles,
  reorderList,
} from "@/utils/moment-media";
import type { Attachment } from "@halo-dev/api-client";
import type { AttachmentLike } from "@halo-dev/ui-shared";
import axios, { type AxiosRequestConfig } from "axios";
import { computed, onBeforeUnmount, readonly, ref, type Ref } from "vue";

export type MomentMediaUploadStatus = "idle" | "uploading" | "ready" | "error";

export interface MomentMediaDraftItem {
  id: string;
  status: MomentMediaUploadStatus;
  media?: MomentMedia;
  file?: File;
  fileName?: string;
  previewUrl?: string;
  mediaType: MomentMediaTypeEnum;
  originType?: string;
  progress: number;
  errorMessage?: string;
}

export type MomentMediaUploadFn = (file: File, options?: AxiosRequestConfig) => Promise<Attachment>;

export interface UseMomentMediaOptions {
  medium: Ref<MomentMedia[] | undefined>;
  uploadFile: MomentMediaUploadFn;
  maxCount?: number;
  onWarning?: (message: string) => void;
  onError?: (message: string) => void;
}

let nextMediaItemSeq = 0;

function createDraftItemId(): string {
  nextMediaItemSeq += 1;
  return `moment-media-${nextMediaItemSeq}`;
}

function createReadyDraftItem(media: MomentMedia): MomentMediaDraftItem {
  return {
    id: createDraftItemId(),
    status: "ready",
    media,
    mediaType: media.type || "PHOTO",
    originType: media.originType,
    progress: 100,
  };
}

function isSameLocalFile(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

export function useMomentMedia(options: UseMomentMediaOptions) {
  const { medium, uploadFile, maxCount = MAX_MOMENT_MEDIA_COUNT, onWarning, onError } = options;

  const items = ref<MomentMediaDraftItem[]>(
    (medium.value || []).map((media) => createReadyDraftItem(media))
  );

  const controllers = new Map<string, AbortController>();
  const inflightUploads = new Map<string, Promise<boolean>>();
  const ownedObjectUrls = new Map<string, string>();

  const totalCount = computed(() => items.value.length);
  const remainingSlots = computed(() => Math.max(0, maxCount - items.value.length));
  const pendingCount = computed(() => items.value.filter((item) => item.status === "idle").length);
  const isUploading = computed(() => items.value.some((item) => item.status === "uploading"));
  const hasUploadErrors = computed(() => items.value.some((item) => item.status === "error"));

  function syncToMedium() {
    medium.value = items.value
      .filter((item): item is MomentMediaDraftItem & { media: MomentMedia } => {
        return item.status === "ready" && Boolean(item.media);
      })
      .map((item) => item.media);
  }

  function revokeItemObjectUrl(id: string) {
    const objectUrl = ownedObjectUrls.get(id);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      ownedObjectUrls.delete(id);
    }
  }

  function abortAllUploads() {
    for (const controller of controllers.values()) {
      controller.abort();
    }
    controllers.clear();
    inflightUploads.clear();
  }

  function revokeAllObjectUrls() {
    for (const objectUrl of ownedObjectUrls.values()) {
      URL.revokeObjectURL(objectUrl);
    }
    ownedObjectUrls.clear();
  }

  function hasDuplicateUrl(url: string, excludeId?: string): boolean {
    return items.value.some(
      (item) => item.id !== excludeId && item.status === "ready" && item.media?.url === url
    );
  }

  function hasDuplicatePendingFile(file: File): boolean {
    return items.value.some((item) => item.file && isSameLocalFile(item.file, file));
  }

  function uploadSingle(id: string): Promise<boolean> {
    const existingPromise = inflightUploads.get(id);
    if (existingPromise) {
      return existingPromise;
    }

    const target = items.value.find((item) => item.id === id);
    if (!target) {
      return Promise.resolve(true);
    }
    if (target.status === "ready") {
      return Promise.resolve(true);
    }
    if (!target.file) {
      return Promise.resolve(false);
    }

    controllers.get(id)?.abort();
    const controller = new AbortController();
    controllers.set(id, controller);

    target.status = "uploading";
    target.progress = 0;
    target.errorMessage = undefined;

    const file = target.file;

    const task = uploadFile(file, {
      signal: controller.signal,
      onUploadProgress: (progressEvent) => {
        const current = items.value.find((item) => item.id === id);
        if (!current || current.status !== "uploading") {
          return;
        }
        if (progressEvent.total && progressEvent.total > 0) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          current.progress = Math.min(99, Math.max(0, percent));
        }
      },
    })
      .then((attachment) => {
        if (controllers.get(id) !== controller) {
          return false;
        }
        controllers.delete(id);

        const currentIndex = items.value.findIndex((item) => item.id === id);
        if (currentIndex < 0) {
          return false;
        }

        const media = attachmentToMomentMedia(attachment, file);
        if (!media) {
          const current = items.value[currentIndex];
          current.status = "error";
          current.progress = 0;
          current.errorMessage = "上传成功但未返回有效媒体地址";
          onError?.(`${file.name} 上传失败：未返回有效媒体地址`);
          return false;
        }

        if (hasDuplicateUrl(media.url!, id)) {
          revokeItemObjectUrl(id);
          items.value.splice(currentIndex, 1);
          onWarning?.("已过滤重复添加的附件");
          syncToMedium();
          return true;
        }

        const current = items.value[currentIndex];
        current.status = "ready";
        current.media = media;
        current.mediaType = media.type || current.mediaType;
        current.originType = media.originType || current.originType;
        current.progress = 100;
        current.errorMessage = undefined;
        syncToMedium();
        return true;
      })
      .catch((error) => {
        if (controllers.get(id) === controller) {
          controllers.delete(id);
        }
        if (controller.signal.aborted || axios.isCancel(error)) {
          return false;
        }
        const current = items.value.find((item) => item.id === id);
        if (!current) {
          return false;
        }
        const message = extractUploadErrorMessage(error);
        current.status = "error";
        current.progress = 0;
        current.errorMessage = message;
        onError?.(`${file.name} 上传失败：${message}`);
        return false;
      })
      .finally(() => {
        if (inflightUploads.get(id) === task) {
          inflightUploads.delete(id);
        }
      });

    inflightUploads.set(id, task);
    return task;
  }

  async function uploadAll(): Promise<boolean> {
    const idsToUpload = items.value
      .filter(
        (item) => item.status === "idle" || item.status === "error" || item.status === "uploading"
      )
      .map((item) => item.id);

    if (idsToUpload.length === 0) {
      syncToMedium();
      return true;
    }

    const results = await Promise.all(idsToUpload.map((id) => uploadSingle(id)));
    syncToMedium();

    const hasUnready = items.value.some((item) => item.status !== "ready");
    if (hasUnready) {
      onError?.("部分文件上传失败，请重试或移除");
      return false;
    }

    if (results.some((ok) => !ok)) {
      return false;
    }

    return true;
  }

  function addAttachments(attachments: AttachmentLike[]) {
    let added = false;
    let warnedLimit = false;
    let warnedDuplicate = false;

    for (const attachment of attachments) {
      if (items.value.length >= maxCount) {
        if (!warnedLimit) {
          onWarning?.(`最多允许添加 ${maxCount} 个附件`);
          warnedLimit = true;
        }
        break;
      }

      const media = attachmentLikeToMomentMedia(attachment);
      if (!media?.url) {
        continue;
      }

      if (hasDuplicateUrl(media.url)) {
        if (!warnedDuplicate) {
          onWarning?.("已过滤重复添加的附件");
          warnedDuplicate = true;
        }
        continue;
      }

      items.value.push(createReadyDraftItem(media));
      added = true;
    }

    if (added) {
      syncToMedium();
    }
  }

  function addFiles(files: File[] | FileList) {
    const fileList = Array.from(files);
    if (fileList.length === 0) {
      return;
    }

    if (items.value.length >= maxCount) {
      onWarning?.(`最多允许添加 ${maxCount} 个附件`);
      return;
    }

    let duplicateCount = 0;
    const uniqueFiles: File[] = [];
    for (const file of fileList) {
      const isDuplicate =
        hasDuplicatePendingFile(file) || uniqueFiles.some((other) => isSameLocalFile(other, file));
      if (isDuplicate) {
        duplicateCount++;
        continue;
      }
      uniqueFiles.push(file);
    }

    if (duplicateCount > 0) {
      onWarning?.("已过滤重复添加的文件");
    }

    if (uniqueFiles.length === 0) {
      return;
    }

    const { accepted, unsupportedCount, overflowCount } = filterSelectableFiles(
      uniqueFiles,
      items.value.length,
      maxCount
    );

    if (unsupportedCount > 0) {
      onWarning?.(
        accepted.length > 0
          ? `已忽略 ${unsupportedCount} 个不支持的文件，仅支持图片、视频和音频`
          : "仅支持上传图片、视频或音频文件"
      );
    }

    if (overflowCount > 0) {
      onWarning?.(`最多允许添加 ${maxCount} 个附件，已忽略超出的 ${overflowCount} 个文件`);
    }

    for (const entry of accepted) {
      const id = createDraftItemId();
      const previewUrl =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(entry.file)
          : undefined;

      if (previewUrl) {
        ownedObjectUrls.set(id, previewUrl);
      }

      items.value.push({
        id,
        status: "idle",
        file: entry.file,
        fileName: entry.file.name,
        previewUrl,
        mediaType: entry.type,
        originType: entry.originType,
        progress: 0,
      });
    }
  }

  function retryItem(id: string) {
    const target = items.value.find((item) => item.id === id);
    if (!target || target.status !== "error" || !target.file) {
      return;
    }
    void uploadSingle(id);
  }

  function reorderItems(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= items.value.length ||
      toIndex >= items.value.length
    ) {
      return;
    }
    items.value = reorderList(items.value, fromIndex, toIndex);
    syncToMedium();
  }

  function reorderByIds(ids: readonly string[]) {
    if (ids.length !== items.value.length) {
      return;
    }
    const itemMap = new Map(items.value.map((item) => [item.id, item]));
    const next: MomentMediaDraftItem[] = [];
    for (const id of ids) {
      const found = itemMap.get(id);
      if (!found) {
        return;
      }
      next.push(found);
    }
    items.value = next;
    syncToMedium();
  }

  function removeItem(id: string) {
    const index = items.value.findIndex((item) => item.id === id);
    if (index < 0) {
      return;
    }

    const controller = controllers.get(id);
    if (controller) {
      controller.abort();
      controllers.delete(id);
    }
    inflightUploads.delete(id);

    revokeItemObjectUrl(id);
    items.value.splice(index, 1);
    syncToMedium();
  }

  function reset(nextMedium?: MomentMedia[]) {
    abortAllUploads();
    revokeAllObjectUrls();
    const initial = nextMedium ?? medium.value ?? [];
    items.value = initial.map((media) => createReadyDraftItem(media));
    syncToMedium();
  }

  onBeforeUnmount(() => {
    abortAllUploads();
    revokeAllObjectUrls();
  });

  return {
    items: readonly(items),
    maxCount,
    totalCount,
    remainingSlots,
    pendingCount,
    isUploading,
    hasUploadErrors,
    addAttachments,
    addFiles,
    uploadAll,
    retryItem,
    reorderItems,
    reorderByIds,
    removeItem,
    reset,
  };
}
