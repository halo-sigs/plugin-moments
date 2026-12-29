<script lang="ts" setup>
import { VSkeleton, VSkeletonText } from "@halo-dev/components";
import { computed } from "vue";

export type TextEditorMinHeight = "compact" | "default";

const { minHeight = "default", showToolbar = false } = defineProps<{
  minHeight?: TextEditorMinHeight;
  showToolbar?: boolean;
}>();

const toolbarPrimaryWidths = [56, 24, 24, 24, 24, 24];
const toolbarSecondaryWidths = [24, 24, 24, 24];

const bodyHeightClass = computed(() =>
  minHeight === "compact" ? ":uno: min-h-[5.25rem]" : ":uno: min-h-[6.5rem]"
);

const bodyLines = 2;

const bodyWidths = computed(() => (minHeight === "compact" ? ["64%", "38%"] : ["58%", "34%"]));
</script>

<template>
  <div
    class=":uno: halo-moment-editor-skeleton rounded-t-base box-border"
    role="status"
    aria-busy="true"
    aria-label="编辑器加载中"
  >
    <div
      v-if="showToolbar"
      class=":uno: px-2.5 border-b border-border rounded-t-base bg-surface-subtle flex gap-1.5 h-12 items-center box-border overflow-hidden"
    >
      <VSkeleton
        v-for="(width, index) in toolbarPrimaryWidths"
        :key="`primary-${index}`"
        :width="width"
        :height="24"
        shape="rect"
        class=":uno: shrink-0"
      />
      <span class=":uno: mx-0.5 bg-border shrink-0 h-4 w-px" aria-hidden="true" />
      <VSkeleton
        v-for="(width, index) in toolbarSecondaryWidths"
        :key="`secondary-${index}`"
        :width="width"
        :height="24"
        shape="rect"
        class=":uno: shrink-0"
      />
    </div>

    <div class=":uno: px-3.5 py-3 box-border sm:py-3.5 sm:pl-16 sm:pr-5" :class="bodyHeightClass">
      <VSkeletonText
        :lines="bodyLines"
        :widths="bodyWidths"
        line-height="0.875rem"
        spacing="0.625rem"
      />
    </div>
  </div>
</template>
