<script lang="ts" setup>
import { momentsConsoleApiClient, momentsCoreApiClient } from "@/api";
import type { JsonPatchInner, Moment, MomentMedia } from "@/api/generated";
import EmotionAttachmentEditor from "@/components/EmotionAttachmentEditor.vue";
import MomentMediaList from "@/components/MomentMediaList.vue";
import MomentMediaPicker from "@/components/MomentMediaPicker.vue";
import ReleaseTimePicker from "@/components/ReleaseTimePicker.vue";
import TextEditorSkeleton, { type TextEditorMinHeight } from "@/components/TextEditorSkeleton.vue";
import { useMomentDraft } from "@/composables/use-moment-draft";
import { useMomentMedia } from "@/composables/use-moment-media";
import { useConsoleTagQueryFetch } from "@/composables/use-tag";
import { normalizeEmotion } from "@/utils/emotional-attachment";
import { consoleApiClient } from "@halo-dev/api-client";
import {
  IconEye,
  IconEyeOff,
  IconSendPlaneFill,
  Toast,
  VButton,
  VCard,
  VTag,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import type { AxiosRequestConfig } from "axios";
import { cloneDeep } from "es-toolkit";
import { computed, defineAsyncComponent, ref, shallowRef, toRaw } from "vue";
import MingcuteHashtagLine from "~icons/mingcute/hashtag-line";
import MingcuteLocationLine from "~icons/mingcute/location-line";
import MingcuteSunCloudyLine from "~icons/mingcute/sun-cloudy-line";

const TextEditor = defineAsyncComponent(() => import("@/components/TextEditor.vue"));

const props = withDefaults(
  defineProps<{
    moment?: Moment;
    autofocus?: boolean | "start" | "end";
  }>(),
  {
    moment: undefined,
    autofocus: false,
  }
);

const emit = defineEmits<{
  (event: "update"): void;
  (event: "cancel"): void;
}>();

const queryClient = useQueryClient();

const initMoment: Moment = {
  spec: {
    content: {
      raw: "",
      html: "",
      medium: [],
    },
    releaseTime: new Date().toISOString(),
    owner: "",
    // @unocss-skip-start
    visible: "PUBLIC",
    // @unocss-skip-end
    tags: [],
    approved: true,
  },
  metadata: {
    generateName: "moment-",
    name: "",
  },
  kind: "Moment",
  apiVersion: "moment.halo.run/v1alpha1",
};

function createInitialFormState(): Moment {
  if (props.moment) {
    return cloneDeep(props.moment);
  }
  return cloneDeep(initMoment);
}

function createInitialReleaseTime(): Date | null {
  if (props.moment?.spec.releaseTime) {
    return new Date(props.moment.spec.releaseTime);
  }
  return null;
}

const editorRef = ref<{ focus?: () => void; triggerTagSuggestion?: () => void } | null>(null);
const showToolbar = shallowRef(false);
const isEditorReady = shallowRef(false);

// 用户选择的发布时间，null 表示未设置（发布时自动填充当前时间）
const releaseTime = ref<Date | null>(createInitialReleaseTime());
const formState = ref<Moment>(createInitialFormState());

const releaseTimeChanged = computed(() => {
  if (!releaseTime.value) {
    return false;
  }
  const origin = props.moment?.spec.releaseTime;
  return !origin || new Date(origin).getTime() !== releaseTime.value.getTime();
});

const saving = ref<boolean>(false);
const emotionLoading = ref(false);
const isUpdateMode = computed(() => !!formState.value.metadata.creationTimestamp);
const editorMinHeight = computed<TextEditorMinHeight>(() =>
  isUpdateMode.value ? "compact" : "default"
);
const isEditorEmpty = ref<boolean>(true);
const normalizedEmotion = computed(() => normalizeEmotion(formState.value.spec.emotion));

const canUploadMedia = computed(() => utils.permission.has(["system:attachments:manage"]));
const canSelectAttachment = computed(() => utils.permission.has(["system:attachments:view"]));

const formMedium = computed<MomentMedia[] | undefined>({
  get: () => formState.value.spec.content.medium,
  set: (value) => {
    formState.value.spec.content.medium = value;
  },
});

async function handleUploadMedia(file: File, options?: AxiosRequestConfig) {
  const { data } = await consoleApiClient.storage.attachment.uploadAttachmentForConsole(
    {
      file,
    },
    options
  );
  return data;
}

const {
  items: mediaItems,
  maxCount: uploadMediumNum,
  remainingSlots: remainingMediaSlots,
  isUploading: isUploadingMedia,
  addAttachments: onAttachmentsSelect,
  addFiles: onFilesSelect,
  uploadAll: uploadPendingMedia,
  retryItem: retryMediaUpload,
  reorderByIds: reorderMediaByIds,
  removeItem: removeMediaItem,
  reset: resetMedia,
} = useMomentMedia({
  medium: formMedium,
  uploadFile: handleUploadMedia,
  onWarning: (message) => Toast.warning(message),
  onError: (message) => Toast.error(message),
});

const invalidateMomentQueries = () => {
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:summary"] });
  queryClient.invalidateQueries({ queryKey: ["moments-tags"] });
};

const handlerCreateOrUpdateMoment = async () => {
  if (saveDisable.value) {
    return;
  }
  const submittedForm = formState.value;
  const submittedDraftKey = draftStorageKey.value;
  const submittedInUpdateMode = isUpdateMode.value;
  const stillOwnsSubmission = () =>
    formState.value === submittedForm && draftStorageKey.value === submittedDraftKey;
  try {
    saving.value = true;
    const uploaded = await uploadPendingMedia();
    if (!uploaded) {
      return;
    }
    if (!stillOwnsSubmission()) return;
    queryEditorTags();
    formState.value.spec.emotion = normalizeEmotion(formState.value.spec.emotion);
    if (isUpdateMode.value) {
      await handleUpdate();
    } else {
      flushDraft();
      const submittedDraft = serializedDraft.value;
      await handleSave(submittedForm);
      if (!stillOwnsSubmission() || serializedDraft.value !== submittedDraft) return;
      if (!clearDraft(submittedDraftKey, submittedDraft)) return;
      handleReset();
    }
  } catch (error) {
    console.error(error);
    Toast.error(submittedInUpdateMode ? "保存失败，请重试" : "发布失败，内容已保留，请重试");
  } finally {
    saving.value = false;
  }
};

const handleSave = async (moment: Moment) => {
  moment.spec.releaseTime = releaseTime.value?.toISOString() ?? new Date().toISOString();
  moment.spec.approved = true;

  await momentsConsoleApiClient.moment.createMoment({
    moment: moment,
  });

  invalidateMomentQueries();
  emit("update");
  Toast.success("发布成功");
};

const handleUpdate = async () => {
  const jsonPatchInner: JsonPatchInner[] = [
    {
      op: "add",
      path: "/spec/tags",
      value: formState.value.spec.tags || [],
    },
    {
      op: "add",
      path: "/spec/content",
      value: formState.value.spec.content,
    },
    {
      op: "add",
      path: "/spec/visible",
      value: formState.value.spec.visible || "PUBLIC",
    },
  ];

  if (formState.value.spec.emotion) {
    jsonPatchInner.push({
      op: "add",
      path: "/spec/emotion",
      value: formState.value.spec.emotion,
    });
  } else if (props.moment?.spec.emotion) {
    jsonPatchInner.push({ op: "remove", path: "/spec/emotion" });
  }

  if (releaseTimeChanged.value && releaseTime.value) {
    jsonPatchInner.push({
      op: "add",
      path: "/spec/releaseTime",
      value: releaseTime.value.toISOString(),
    });
  }

  await momentsCoreApiClient.moment.patchMoment({
    name: formState.value.metadata.name,
    jsonPatchInner,
  });

  emit("update");
  invalidateMomentQueries();
  Toast.success("保存成功");
};

const parse = new DOMParser();
const queryEditorTags = function () {
  const tags: Set<string> = new Set();
  const document: Document = parse.parseFromString(formState.value.spec.content.raw!, "text/html");
  const nodeList: NodeList = document.querySelectorAll("a.tag");
  if (nodeList) {
    for (const tagNode of nodeList) {
      if (tagNode.textContent) {
        tags.add(tagNode.textContent);
      }
    }
  }
  formState.value.spec.tags = Array.from(tags);
};

const handleReset = () => {
  formState.value = toRaw(cloneDeep(initMoment));
  releaseTime.value = null;
  isEditorEmpty.value = true;
  resetMedia([]);
};

const {
  draftToRestore,
  draftStorageKey,
  serializedDraft,
  restoreDraft,
  discardDraft,
  clearDraft,
  flushDraft,
} = useMomentDraft({
  surface: "console",
  enabled: () => !props.moment,
  form: formState,
  releaseTime,
  isEditorEmpty,
  resetMedia,
  resetForm: handleReset,
});

const saveDisable = computed(() => {
  if (saving.value || emotionLoading.value || isUploadingMedia.value) {
    return true;
  }
  if (normalizeEmotion(formState.value.spec.emotion)) {
    return false;
  }
  if (mediaItems.value.length > 0 && mediaItems.value.length <= uploadMediumNum) {
    return false;
  }
  if (!isEditorEmpty.value) {
    return false;
  }

  if (isUpdateMode.value) {
    if (props.moment?.spec.emotion) {
      return false;
    }
    const oldVisible = props.moment?.spec.visible;
    if (oldVisible != formState.value.spec.visible) {
      return false;
    }
    if (releaseTimeChanged.value) {
      return false;
    }
  }

  return true;
});

const handlerCancel = () => {
  emit("cancel");
};

function handleToggleVisible() {
  // @unocss-skip-start
  const { visible: currentVisible } = formState.value.spec;
  // @unocss-skip-end
  formState.value.spec.visible = currentVisible === "PUBLIC" ? "PRIVATE" : "PUBLIC";
}

function handleTriggerTag() {
  editorRef.value?.triggerTagSuggestion?.();
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented) {
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    handlerCreateOrUpdateMoment();
    return;
  }
  if (event.key === "Escape" && isUpdateMode.value) {
    event.preventDefault();
    handlerCancel();
  }
}
</script>

<template>
  <VCard
    flush
    overflow="visible"
    class=":uno: shrink transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20"
  >
    <div
      v-if="draftToRestore"
      class=":uno: flex flex-wrap items-center gap-2 px-4 py-3 text-control-sm"
    >
      <p class=":uno: mr-auto">检测到此浏览器中有未发布的草稿。</p>
      <VButton size="sm" variant="ghost" @click="discardDraft">丢弃草稿</VButton>
      <VButton size="sm" color="primary" @click="restoreDraft">恢复草稿</VButton>
    </div>
    <TextEditorSkeleton
      v-if="!draftToRestore && !isEditorReady"
      :min-height="editorMinHeight"
      :show-toolbar="showToolbar"
    />
    <TextEditor
      v-if="!draftToRestore"
      :key="draftStorageKey"
      ref="editorRef"
      v-model:raw="formState.spec.content.raw"
      v-model:html="formState.spec.content.html"
      v-model:isEmpty="isEditorEmpty"
      :show-toolbar="showToolbar"
      :show-loading-skeleton="false"
      :autofocus="autofocus || (isUpdateMode ? 'end' : false)"
      :min-height="editorMinHeight"
      :tag-query-fetch="useConsoleTagQueryFetch"
      summary-query-key="plugin:moments:summary"
      tabindex="-1"
      :class="saving ? ':uno: pointer-events-none opacity-60' : ''"
      @ready="isEditorReady = true"
      @keydown="handleKeydown"
    />

    <MomentMediaList
      v-if="!draftToRestore"
      :items="mediaItems"
      :max-count="uploadMediumNum"
      :disabled="saving"
      @remove="removeMediaItem"
      @retry="retryMediaUpload"
      @reorder="reorderMediaByIds"
    />
    <p
      v-if="!draftToRestore && mediaItems.some((item) => item.file && item.status !== 'ready')"
      class=":uno: px-4 pb-3 text-control-xs text-foreground-muted"
    >
      草稿只保留已上传的附件。待上传文件需在刷新前完成上传。
    </p>

    <div
      v-if="!draftToRestore && normalizedEmotion"
      class=":uno: text-control-xs text-foreground-muted px-3.5 pb-2.5 flex flex-wrap gap-2 items-center"
    >
      <VTag v-if="normalizedEmotion.mood" color="primary" variant="soft" size="sm" rounded>
        {{ normalizedEmotion.mood }}
      </VTag>
      <span v-if="normalizedEmotion.weather" class=":uno: inline-flex gap-1 items-center">
        <MingcuteSunCloudyLine class=":uno: shrink-0 size-3.5" aria-hidden="true" />
        {{ normalizedEmotion.weather }}
      </span>
      <span v-if="normalizedEmotion.location" class=":uno: inline-flex gap-1 items-center">
        <MingcuteLocationLine class=":uno: shrink-0 size-3.5" aria-hidden="true" />
        {{ normalizedEmotion.location }}
      </span>
    </div>

    <div
      v-if="!draftToRestore"
      class=":uno: px-3 py-2 border-t border-border flex flex-wrap gap-2 items-center justify-between"
    >
      <div class=":uno: flex gap-1 items-center">
        <VButton
          size="sm"
          :variant="showToolbar ? 'soft' : 'ghost'"
          :color="showToolbar ? 'primary' : 'neutral'"
          shape="circle"
          :label="showToolbar ? '收起格式工具栏' : '展开格式工具栏'"
          @click="showToolbar = !showToolbar"
        >
          <span class=":uno: text-control-xs leading-none font-bold">Aa</span>
        </VButton>
        <VButton
          size="sm"
          variant="ghost"
          shape="circle"
          label="插入 #标签"
          @click="handleTriggerTag"
        >
          <template #icon>
            <MingcuteHashtagLine />
          </template>
        </VButton>
        <MomentMediaPicker
          :can-upload="canUploadMedia"
          :can-select="canSelectAttachment"
          :active="mediaItems.length > 0"
          :disabled="saving"
          :remaining-slots="remainingMediaSlots"
          :max-count="uploadMediumNum"
          @select-files="onFilesSelect"
          @select-attachments="onAttachmentsSelect"
        />
        <EmotionAttachmentEditor
          v-model="formState.spec.emotion"
          :disabled="saving"
          @update:loading="emotionLoading = $event"
        />
      </div>

      <div
        class=":uno: flex flex-wrap gap-1.5 items-center justify-between sm:justify-end"
        :class="isUpdateMode || releaseTime ? ':uno: w-full sm:w-auto' : ''"
      >
        <div class=":uno: flex gap-1 items-center">
          <ReleaseTimePicker v-model="releaseTime" />

          <VButton
            size="sm"
            :variant="formState.spec.visible === 'PRIVATE' ? 'soft' : 'ghost'"
            :color="formState.spec.visible === 'PRIVATE' ? 'primary' : 'neutral'"
            shape="round"
            :label="
              formState.spec.visible === 'PRIVATE'
                ? '当前仅自己可见，点击设为公开'
                : '当前公开可见，点击设为私有'
            "
            @click="handleToggleVisible"
          >
            <template #icon>
              <IconEyeOff v-if="formState.spec.visible === 'PRIVATE'" />
              <IconEye v-else />
            </template>
            <span class=":uno: hidden sm:inline-block">
              {{ formState.spec.visible === "PRIVATE" ? "私有" : "公开" }}
            </span>
          </VButton>
        </div>

        <div class=":uno: ml-auto flex shrink-0 gap-1.5 items-center sm:ml-0">
          <VButton v-if="isUpdateMode" size="sm" variant="ghost" @click="handlerCancel">
            取消
          </VButton>

          <div v-permission="['plugin:moments:manage']" class=":uno: h-fit">
            <VButton
              :disabled="saveDisable"
              :loading="saving"
              size="sm"
              color="primary"
              :label="isUpdateMode ? '保存修改（⌘/Ctrl + Enter）' : '发布瞬间（⌘/Ctrl + Enter）'"
              @click="handlerCreateOrUpdateMoment"
            >
              <template #icon>
                <IconSendPlaneFill />
              </template>
              {{ isUpdateMode ? "保存" : "发布" }}
            </VButton>
          </div>
        </div>
      </div>
    </div>
  </VCard>
</template>
