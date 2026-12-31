<script setup lang="ts">
import type { FollowUpRequest, UpdateFollowUpRequest } from "@/api/generated";
import ReleaseTimePicker from "@/components/ReleaseTimePicker.vue";
import TextEditorSkeleton from "@/components/TextEditorSkeleton.vue";
import { useConsoleTagQueryFetch, useUCTagQueryFetch } from "@/composables/use-tag";
import {
  buildFollowUpAppendPayload,
  buildFollowUpUpdatePatch,
  hasFollowUpEditChanges,
  isFollowUpAppendValid,
} from "@/utils/follow-up";
import { IconSendPlaneFill, VButton, VCard } from "@halo-dev/components";
import { computed, defineAsyncComponent, shallowRef, useTemplateRef } from "vue";
import MingcuteHashtagLine from "~icons/mingcute/hashtag-line";

const TextEditor = defineAsyncComponent(() => import("@/components/TextEditor.vue"));

export type FollowUpEditorPayload = FollowUpRequest | UpdateFollowUpRequest;

const props = withDefaults(
  defineProps<{
    uc: boolean;
    mode: "append" | "edit";
    initialHtml?: string;
    originalCreatedAt?: string;
    submitting?: boolean;
    disabled?: boolean;
  }>(),
  {
    initialHtml: "",
    originalCreatedAt: undefined,
    submitting: false,
    disabled: false,
  }
);

const emit = defineEmits<{
  (event: "submit", payload: FollowUpEditorPayload): void;
  (event: "cancel"): void;
}>();

const editorRef = useTemplateRef<{
  focus?: () => void;
  triggerTagSuggestion?: () => void;
  getHTML?: () => string;
}>("editor");

const showToolbar = shallowRef(false);
const isEditorReady = shallowRef(false);
const rawHtml = shallowRef(props.initialHtml);
const htmlContent = shallowRef(props.initialHtml);
const baselineHtml = shallowRef(props.initialHtml);
const isEditorEmpty = shallowRef(!props.initialHtml);
const releaseTime = shallowRef<Date | null>(
  props.mode === "edit" && props.originalCreatedAt ? new Date(props.originalCreatedAt) : null
);

const isBusy = computed(() => !isEditorReady.value || props.submitting || props.disabled);
const tagQueryFetch = computed(() => (props.uc ? useUCTagQueryFetch : useConsoleTagQueryFetch));
const summaryQueryKey = computed(() =>
  props.uc ? "plugin:moments:uc:summary" : "plugin:moments:summary"
);
const editorPlaceholder = computed(() =>
  props.mode === "edit"
    ? "编辑后续内容… 输入 # 添加标签"
    : "补充这条瞬间的最新进展… 输入 # 添加标签"
);
const submitText = computed(() => (props.mode === "edit" ? "保存" : "追加"));
const submitAriaLabel = computed(() =>
  props.mode === "edit" ? "保存后续（⌘/Ctrl + Enter）" : "追加后续（⌘/Ctrl + Enter）"
);

const canSubmit = computed(() => {
  if (isBusy.value) {
    return false;
  }
  if (props.mode === "append") {
    return isFollowUpAppendValid({
      currentHtml: htmlContent.value,
      isEditorEmpty: isEditorEmpty.value,
      time: releaseTime.value,
    });
  }
  return hasFollowUpEditChanges({
    baselineHtml: baselineHtml.value,
    currentHtml: htmlContent.value,
    isEditorEmpty: isEditorEmpty.value,
    originalCreatedAt: props.originalCreatedAt,
    time: releaseTime.value,
  });
});

function buildCurrentPayload(): FollowUpEditorPayload | undefined {
  if (isBusy.value) {
    return undefined;
  }
  if (props.mode === "append") {
    return buildFollowUpAppendPayload({
      currentHtml: htmlContent.value,
      isEditorEmpty: isEditorEmpty.value,
      time: releaseTime.value,
      now: Date.now(),
    });
  }
  return buildFollowUpUpdatePatch({
    baselineHtml: baselineHtml.value,
    currentHtml: htmlContent.value,
    isEditorEmpty: isEditorEmpty.value,
    originalCreatedAt: props.originalCreatedAt,
    time: releaseTime.value,
    now: Date.now(),
  });
}

function handleEditorReady(normalizedHtml: string) {
  isEditorReady.value = true;
  if (props.mode === "edit") {
    baselineHtml.value = normalizedHtml;
    rawHtml.value = normalizedHtml;
    htmlContent.value = normalizedHtml;
  }
}

function handleTriggerTag() {
  if (isBusy.value) {
    return;
  }
  editorRef.value?.triggerTagSuggestion?.();
}

function handleCancel() {
  if (props.submitting) {
    return;
  }
  emit("cancel");
}

function handleSubmit() {
  const payload = buildCurrentPayload();
  if (!payload) {
    return;
  }
  emit("submit", payload);
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented) {
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    handleSubmit();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    handleCancel();
  }
}

defineExpose({
  focus: () => editorRef.value?.focus?.(),
});
</script>

<template>
  <VCard
    flush
    overflow="visible"
    class=":uno: shrink transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20"
  >
    <TextEditorSkeleton v-if="!isEditorReady" min-height="compact" :show-toolbar="showToolbar" />
    <TextEditor
      ref="editor"
      v-model:raw="rawHtml"
      v-model:html="htmlContent"
      v-model:isEmpty="isEditorEmpty"
      :show-toolbar="showToolbar"
      :show-loading-skeleton="false"
      autofocus="end"
      min-height="compact"
      :placeholder="editorPlaceholder"
      :tag-query-fetch="tagQueryFetch"
      :summary-query-key="summaryQueryKey"
      tabindex="-1"
      :class="submitting ? ':uno: pointer-events-none opacity-60' : ''"
      @ready="handleEditorReady"
      @keydown="handleKeydown"
    />

    <div
      class=":uno: px-3 py-2 border-t border-border flex flex-wrap gap-2 items-center justify-between"
    >
      <div class=":uno: flex gap-1 items-center">
        <VButton
          size="sm"
          :variant="showToolbar ? 'soft' : 'ghost'"
          :color="showToolbar ? 'primary' : 'neutral'"
          shape="circle"
          :disabled="isBusy"
          :label="showToolbar ? '收起格式工具栏' : '展开格式工具栏'"
          @click="showToolbar = !showToolbar"
        >
          <span class=":uno: text-control-xs leading-none font-bold">Aa</span>
        </VButton>
        <VButton
          size="sm"
          variant="ghost"
          shape="circle"
          :disabled="isBusy"
          label="插入 #标签"
          @click="handleTriggerTag"
        >
          <template #icon>
            <MingcuteHashtagLine />
          </template>
        </VButton>
      </div>

      <div
        class=":uno: flex flex-wrap gap-1.5 items-center justify-between sm:justify-end"
        :class="mode === 'edit' || releaseTime ? ':uno: w-full sm:w-auto' : ''"
      >
        <div class=":uno: flex gap-1 items-center">
          <ReleaseTimePicker v-model="releaseTime" :disabled="isBusy" />
        </div>

        <div class=":uno: ml-auto flex shrink-0 gap-1.5 items-center sm:ml-0">
          <VButton size="sm" variant="ghost" :disabled="submitting" @click="handleCancel">
            取消
          </VButton>
          <VButton
            size="sm"
            color="primary"
            :disabled="!canSubmit"
            :loading="submitting"
            :label="submitAriaLabel"
            @click="handleSubmit"
          >
            <template #icon>
              <IconSendPlaneFill />
            </template>
            {{ submitText }}
          </VButton>
        </div>
      </div>
    </div>
  </VCard>
</template>
