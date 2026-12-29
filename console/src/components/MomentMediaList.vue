<script setup lang="ts">
import MediaCard from "@/components/MediaCard.vue";
import type { MomentMediaDraftItem } from "@/composables/use-moment-media";
import { computed, onBeforeUnmount, useTemplateRef, watch } from "vue";
import { useDraggable } from "vue-draggable-plus";

const {
  items,
  maxCount,
  disabled = false,
} = defineProps<{
  items: readonly Readonly<MomentMediaDraftItem>[];
  maxCount: number;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  remove: [id: string];
  retry: [id: string];
  reorder: [ids: string[]];
}>();

const listRef = useTemplateRef<HTMLUListElement>("list");

const isUploading = computed(() => items.some((item) => item.status === "uploading"));
const hasErrors = computed(() => items.some((item) => item.status === "error"));
const pendingCount = computed(() => items.filter((item) => item.status === "idle").length);
const canReorder = computed(() => !disabled && !isUploading.value && items.length > 1);

const draggableItems = computed<Readonly<MomentMediaDraftItem>[]>({
  get: () => [...items],
  set: (nextItems) => {
    emit(
      "reorder",
      nextItems.map((item) => item.id)
    );
  },
});

const draggable = useDraggable(listRef, draggableItems, {
  immediate: false,
  animation: 150,
  draggable: "[data-draggable='true']",
  filter: "button, .btn",
  preventOnFilter: false,
  ghostClass: "moment-media-ghost",
});

watch(
  [listRef, canReorder],
  ([el, enabled]) => {
    if (el && enabled) {
      draggable.start(el);
    } else {
      draggable.destroy();
    }
  },
  { flush: "post", immediate: true }
);

onBeforeUnmount(() => {
  draggable.destroy();
});

const statusHint = computed(() => {
  if (isUploading.value) {
    return "正在上传…";
  }
  if (hasErrors.value) {
    return "部分上传失败，请重试或移除";
  }
  const parts: string[] = [];
  if (pendingCount.value > 0) {
    parts.push("发布时上传");
  }
  if (canReorder.value) {
    parts.push("拖拽可排序");
  }
  return parts.join(" · ");
});
</script>

<template>
  <div v-if="items.length" class=":uno: px-3.5 pb-2.5 flex flex-wrap gap-2 items-center">
    <ul ref="list" class=":uno: m-0 p-0 list-none flex flex-wrap gap-2" role="list">
      <li
        v-for="item in items"
        :key="item.id"
        :data-draggable="canReorder ? 'true' : 'false'"
        class=":uno: border rounded-base size-18 overflow-hidden"
        :class="[
          item.status === 'error' ? ':uno: border-danger' : ':uno: border-border',
          canReorder ? ':uno: cursor-grab active:cursor-grabbing' : '',
        ]"
      >
        <MediaCard :item="item" @remove="emit('remove', $event)" @retry="emit('retry', $event)" />
      </li>
    </ul>

    <span class=":uno: text-control-xs text-foreground-muted tabular-nums">
      {{ items.length }} / {{ maxCount }}
    </span>
    <span
      v-if="statusHint"
      class=":uno: text-control-xs"
      :class="hasErrors ? ':uno: text-danger-strong' : ':uno: text-foreground-muted'"
    >
      {{ statusHint }}
    </span>
  </div>
</template>

<style scoped>
@layer halo-plugins.PluginMoments {
  .moment-media-ghost {
    opacity: 0.4;
  }
}
</style>
