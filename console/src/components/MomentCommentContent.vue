<script setup lang="ts">
import { useCommentProviders } from "@/composables/use-comment-providers";

withDefaults(
  defineProps<{
    content?: string;
  }>(),
  {
    content: "",
  }
);

const { contentProvider } = useCommentProviders();
</script>

<template>
  <div class=":uno: moment-comment-body min-w-0">
    <component
      :is="contentProvider.component"
      v-if="contentProvider"
      :key="content"
      :content="content"
    />
  </div>
</template>
