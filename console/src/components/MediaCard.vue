<script lang="ts" setup>
import type { MomentMedia } from "@/api/generated";
import { IconClose, VButton } from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import MingcuteMusic2Line from "~icons/mingcute/music-2-line";
import MingcuteVideoLine from "~icons/mingcute/video-line";

const props = withDefaults(
  defineProps<{
    media: MomentMedia;
  }>(),
  {}
);

const emit = defineEmits<{
  (event: "remove", media: MomentMedia): void;
}>();

const handleRemoveClick = () => {
  emit("remove", props.media);
};

const canPlayType = (type?: string) => {
  if (!type) {
    return false;
  }
  const obj = document.createElement("video");
  return !!obj.canPlayType(type);
};
const audioType = (type?: string) => {
  if (!type) {
    return false;
  }
  const obj = document.createElement("audio");
  return !!obj.canPlayType(type);
};

const getExtname = (type?: string) => {
  if (!type) {
    return "";
  }
  const ext = type.split("/");
  if (ext.length > 1) {
    if (ext) return ext[1].toLowerCase();
  }
  return "";
};
</script>
<template>
  <div class=":uno: relative overflow-hidden">
    <template v-if="media.type == 'PHOTO'">
      <div class=":uno: aspect-square">
        <img
          :src="utils.attachment.getThumbnailUrl(media.url!, 'S')"
          class=":uno: size-full object-cover"
          loading="lazy"
        />
      </div>
    </template>
    <template v-else-if="media.type == 'VIDEO'">
      <div class=":uno: aspect-square">
        <video
          v-if="canPlayType(media.originType)"
          class=":uno: size-full object-cover"
          preload="metadata"
        >
          <source :src="media.url" :type="media.originType" />
        </video>
        <div
          v-else
          class=":uno: bg-surface-muted flex flex-col size-full items-center justify-center space-y-1"
        >
          <MingcuteVideoLine />
          <span class=":uno: text-control-xs text-foreground-muted">
            {{ getExtname(media.originType) }}
          </span>
        </div>
      </div>
    </template>
    <template v-else-if="media.type == 'AUDIO'">
      <div class=":uno: aspect-square">
        <audio v-if="audioType(media.originType)" class=":uno: object-cover" preload="metadata">
          <source :src="media.url" :type="media.originType" />
        </audio>
        <div
          v-else
          class=":uno: bg-surface-muted flex flex-col size-full items-center justify-center space-y-1"
        >
          <MingcuteMusic2Line />
          <span class=":uno: text-control-xs text-foreground-muted">
            {{ getExtname(media.originType) }}
          </span>
        </div>
      </div>
    </template>
    <VButton
      class=":uno: right-1 top-1 absolute"
      size="xs"
      variant="ghost"
      shape="circle"
      label="移除附件"
      @click="handleRemoveClick"
    >
      <template #icon>
        <IconClose />
      </template>
    </VButton>
  </div>
</template>
