<script setup lang="ts">
import { sanitizeCommentHtml } from "@/utils/comment-html";
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    content?: string;
  }>(),
  {
    content: "",
  }
);

const sanitizedContent = computed(() => sanitizeCommentHtml(props.content));
</script>

<template>
  <div
    class=":uno: moment-comment-default-content halo-content halo-content-sm text-control-sm text-foreground-secondary leading-[1.65] whitespace-pre-wrap break-anywhere"
    v-html="sanitizedContent"
  ></div>
</template>
