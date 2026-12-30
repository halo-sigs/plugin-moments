<script lang="ts" setup>
import MomentEdit from "@/components/MomentEdit.vue";
import { VButton } from "@halo-dev/components";

defineProps<{
  editMode?: boolean;
  previewMode?: boolean;
  config?: Record<string, unknown>;
}>();
</script>

<template>
  <WidgetCard title="发布瞬间" :body-class="['!overflow-auto']">
    <div v-if="previewMode" class=":uno: flex flex-col h-full">
      <div class=":uno: text-control-sm text-foreground-muted px-3.5 py-3 flex-1">
        记录此刻的想法…
      </div>
      <div class=":uno: px-3 py-2 border-t border-border flex items-center justify-end">
        <VButton size="sm" color="primary">发布</VButton>
      </div>
    </div>
    <div v-else class=":uno: moments-content flex flex-col h-full min-h-0">
      <MomentEdit embedded />
    </div>
  </WidgetCard>
</template>
