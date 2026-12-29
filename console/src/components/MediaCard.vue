<script lang="ts" setup>
import type { MomentMediaDraftItem } from "@/composables/use-moment-media";
import { IconClose, IconRefreshLine, VButton } from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { computed, type CSSProperties } from "vue";
import MingcuteMusic2Line from "~icons/mingcute/music-2-line";
import MingcuteVideoLine from "~icons/mingcute/video-line";

const { item } = defineProps<{
  item: Readonly<MomentMediaDraftItem>;
}>();

const emit = defineEmits<{
  remove: [id: string];
  retry: [id: string];
}>();

const photoSrc = computed(() => {
  if (item.previewUrl) {
    return item.previewUrl;
  }
  if (item.media?.url) {
    return utils.attachment.getThumbnailUrl(item.media.url, "S");
  }
  return "";
});

const mediaSrc = computed(() => item.previewUrl || item.media?.url || "");
const isUploading = computed(() => item.status === "uploading");
const isError = computed(() => item.status === "error");

const extname = computed(() => {
  if (item.originType) {
    const ext = item.originType.split("/");
    if (ext.length > 1 && ext[1]) {
      return ext[1].toLowerCase();
    }
  }
  if (item.fileName) {
    const dotIndex = item.fileName.lastIndexOf(".");
    if (dotIndex > -1 && dotIndex < item.fileName.length - 1) {
      return item.fileName.slice(dotIndex + 1).toLowerCase();
    }
  }
  return "";
});

const canPlayVideo = computed(() => {
  if (!item.originType || !mediaSrc.value || typeof document === "undefined") {
    return false;
  }
  const video = document.createElement("video");
  return Boolean(video.canPlayType(item.originType));
});

const progressRadius = 11;
const progressCircumference = 2 * Math.PI * progressRadius;
const progressDashOffset = computed(() => {
  const clamped = Math.min(100, Math.max(0, item.progress));
  return progressCircumference * (1 - clamped / 100);
});

const removeLabel = computed(() => (isUploading.value ? "取消上传" : "移除附件"));
const retryLabel = computed(() =>
  item.errorMessage ? `上传失败：${item.errorMessage}，点击重试` : "上传失败，点击重试"
);

const removeButtonStyle: CSSProperties = {
  "--btn-height": "1.125rem",
  "--btn-icon-size": "0.75rem",
};
</script>

<template>
  <div class=":uno: size-full relative overflow-hidden">
    <template v-if="item.mediaType === 'PHOTO'">
      <div class=":uno: size-full aspect-square">
        <img
          v-if="photoSrc"
          :src="photoSrc"
          :alt="item.fileName || '媒体预览'"
          :draggable="false"
          class=":uno: size-full select-none object-cover"
          loading="lazy"
          @error="
            !item.previewUrl &&
            item.media?.url &&
            utils.attachment.handleThumbnailError($event, item.media.url)
          "
        />
      </div>
    </template>
    <template v-else-if="item.mediaType === 'VIDEO'">
      <div class=":uno: size-full aspect-square">
        <video
          v-if="canPlayVideo"
          class=":uno: size-full object-cover"
          preload="metadata"
          muted
          playsinline
        >
          <source :src="mediaSrc" :type="item.originType" />
        </video>
        <div
          v-else
          class=":uno: bg-surface-muted flex flex-col size-full items-center justify-center space-y-1"
        >
          <MingcuteVideoLine aria-hidden="true" />
          <span class=":uno: text-control-xs text-foreground-muted">
            {{ extname }}
          </span>
        </div>
      </div>
    </template>
    <template v-else-if="item.mediaType === 'AUDIO'">
      <div
        class=":uno: bg-surface-muted flex flex-col size-full aspect-square items-center justify-center space-y-1"
      >
        <MingcuteMusic2Line aria-hidden="true" />
        <span class=":uno: text-control-xs text-foreground-muted">
          {{ extname }}
        </span>
      </div>
    </template>

    <div
      v-if="isUploading"
      class=":uno: media-card-overlay bg-scrim flex flex-col gap-0.5 items-center inset-0 justify-center absolute"
      role="status"
      aria-live="polite"
    >
      <svg class=":uno: size-7 -rotate-90" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <circle
          cx="14"
          cy="14"
          :r="progressRadius"
          stroke="currentColor"
          stroke-width="2.5"
          class=":uno: opacity-30"
        />
        <circle
          cx="14"
          cy="14"
          :r="progressRadius"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          :stroke-dasharray="progressCircumference"
          :stroke-dashoffset="progressDashOffset"
          class=":uno: transition-[stroke-dashoffset] duration-150"
        />
      </svg>
      <span class=":uno: text-[10px] leading-none font-medium tabular-nums">
        {{ item.progress }}%
      </span>
    </div>

    <div
      v-else-if="isError"
      class=":uno: media-card-overlay bg-scrim-strong flex flex-col gap-1 items-center inset-0 justify-center absolute"
      role="alert"
    >
      <VButton
        size="xs"
        color="neutral"
        variant="solid"
        shape="circle"
        :label="retryLabel"
        @mousedown.stop
        @dragstart.prevent.stop
        @click.stop="emit('retry', item.id)"
      >
        <template #icon>
          <IconRefreshLine aria-hidden="true" />
        </template>
      </VButton>
      <span class=":uno: text-[10px] leading-none">重试</span>
    </div>

    <VButton
      class=":uno: right-1 top-1 shadow-sm ring-1 ring-surface/70 absolute z-10"
      :style="removeButtonStyle"
      size="xs"
      color="neutral"
      variant="solid"
      shape="circle"
      :label="removeLabel"
      @mousedown.stop
      @dragstart.prevent.stop
      @click.stop="emit('remove', item.id)"
    >
      <template #icon>
        <IconClose aria-hidden="true" />
      </template>
    </VButton>
  </div>
</template>

<style scoped>
@layer halo-plugins.PluginMoments {
  .media-card-overlay {
    color: #ffffff;
  }
}
</style>
