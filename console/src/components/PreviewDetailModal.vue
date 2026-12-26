<script setup lang="ts">
import type { MomentMedia } from "@/api/generated";
import { VButton, VModal } from "@halo-dev/components";
import { onBeforeUnmount, onMounted, ref } from "vue";

const props = withDefaults(
  defineProps<{
    media: MomentMedia;
    title?: string;
  }>(),
  {
    media: undefined,
    title: "预览",
  }
);

const emit = defineEmits<{
  (event: "close"): void;
  (event: "prev"): void;
  (event: "next"): void;
}>();

const modal = ref<InstanceType<typeof VModal> | null>(null);

function handleKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowLeft") {
    emit("prev");
  } else if (event.key === "ArrowRight") {
    emit("next");
  }
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
});
</script>
<template>
  <VModal
    ref="modal"
    :title="title"
    :width="1000"
    :layer-closable="true"
    height="80vh"
    mount-to-body
    @close="emit('close')"
  >
    <template #actions>
      <slot name="actions"></slot>
    </template>
    <div
      class=":uno: p-4 bg-surface-subtle flex h-full items-center justify-center overflow-hidden"
    >
      <template v-if="props.media.type === 'PHOTO'">
        <img :src="media?.url" class=":uno: rounded-sm max-h-full max-w-full object-contain" />
      </template>
      <template v-else-if="props.media.type === 'VIDEO'">
        <video controls :src="media?.url" class=":uno: rounded-sm max-h-full max-w-full">
          当前浏览器不支持该视频播放
        </video>
      </template>
      <template v-else-if="props.media.type === 'AUDIO'">
        <audio controls :src="media?.url" class=":uno: max-w-md w-full">
          当前浏览器不支持该音频播放
        </audio>
      </template>
    </div>
    <template #footer>
      <VButton color="neutral" @click="modal?.close()">关闭</VButton>
    </template>
  </VModal>
</template>
