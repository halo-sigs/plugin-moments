<script lang="ts" setup>
import { momentsConsoleApiClient, momentsCoreApiClient } from "@/api";
import type { JsonPatchInner, Moment, MomentMedia, MomentMediaTypeEnum } from "@/api/generated";
import EmotionAttachmentEditor from "@/components/EmotionAttachmentEditor.vue";
import MediaCard from "@/components/MediaCard.vue";
import ReleaseTimePicker from "@/components/ReleaseTimePicker.vue";
import { useConsoleTagQueryFetch } from "@/composables/use-tag";
import { normalizeEmotion } from "@/utils/emotional-attachment";
import {
  IconEye,
  IconEyeOff,
  IconImageAddLine,
  IconSendPlaneFill,
  Toast,
  VButton,
  VCard,
  VLoading,
  VTag,
} from "@halo-dev/components";
import type { AttachmentLike } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { cloneDeep } from "es-toolkit";
import { computed, defineAsyncComponent, onMounted, ref, toRaw } from "vue";
import LucideCloudSun from "~icons/lucide/cloud-sun";
import LucideHash from "~icons/lucide/hash";
import LucideMapPin from "~icons/lucide/map-pin";
import LucideMaximize2 from "~icons/lucide/maximize-2";

export interface MomentComposerDraft {
  moment: Moment;
  releaseTime: Date | null;
  showToolbar: boolean;
}

const TextEditor = defineAsyncComponent({
  loader: () => import("@/components/TextEditor.vue"),
  loadingComponent: VLoading,
});

const props = withDefaults(
  defineProps<{
    moment?: Moment;
    inDrawer?: boolean;
    autofocus?: boolean | "start" | "end";
    initialDraft?: MomentComposerDraft;
  }>(),
  {
    moment: undefined,
    inDrawer: false,
    autofocus: false,
    initialDraft: undefined,
  }
);

const emit = defineEmits<{
  (event: "update"): void;
  (event: "cancel"): void;
  (event: "expand-drawer", draft: MomentComposerDraft): void;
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

const editorRef = ref<{ focus?: () => void; triggerTagSuggestion?: () => void } | null>(null);
const showToolbar = ref(props.inDrawer);

// 用户选择的发布时间，null 表示未设置（发布时自动填充当前时间）
const releaseTime = ref<Date | null>(null);
const formState = ref<Moment>(cloneDeep(initMoment));

onMounted(() => {
  if (props.initialDraft) {
    formState.value = cloneDeep(props.initialDraft.moment);
    releaseTime.value = props.initialDraft.releaseTime
      ? new Date(props.initialDraft.releaseTime.getTime())
      : null;
    showToolbar.value = props.inDrawer || props.initialDraft.showToolbar;
    return;
  }
  if (props.moment) {
    formState.value = cloneDeep(props.moment);
    if (props.moment.spec.releaseTime) {
      releaseTime.value = new Date(props.moment.spec.releaseTime);
    }
  }
});

const releaseTimeChanged = computed(() => {
  if (!releaseTime.value) {
    return false;
  }
  const origin = props.moment?.spec.releaseTime;
  return !origin || new Date(origin).getTime() !== releaseTime.value.getTime();
});

const saving = ref<boolean>(false);
const emotionLoading = ref(false);
const attachmentSelectorModal = ref(false);
const isUpdateMode = computed(() => !!formState.value.metadata.creationTimestamp);
const isEditorEmpty = ref<boolean>(true);
const normalizedEmotion = computed(() => normalizeEmotion(formState.value.spec.emotion));

const invalidateMomentQueries = () => {
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:summary"] });
  queryClient.invalidateQueries({ queryKey: ["moments-tags"] });
};

const handlerCreateOrUpdateMoment = async () => {
  if (saveDisable.value) {
    return;
  }
  try {
    saving.value = true;
    queryEditorTags();
    formState.value.spec.emotion = normalizeEmotion(formState.value.spec.emotion);
    if (isUpdateMode.value) {
      await handleUpdate();
    } else {
      await handleSave(formState.value);
      handleReset();
    }
  } catch (error) {
    console.error(error);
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
};

const supportImageTypes: string[] = [
  "image/apng",
  "image/avif",
  "image/bmp",
  "image/gif",
  "image/x-icon",
  "image/jpg",
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/tiff",
  "image/webp",
];

const supportVideoTypes: string[] = ["video/*"];
const supportAudioTypes: string[] = ["audio/*"];
const accepts = [...supportImageTypes, ...supportVideoTypes, ...supportAudioTypes];

const mediumWhitelist: Map<string, MomentMediaTypeEnum> = new Map([
  ["image", "PHOTO"],
  ["video", "VIDEO"],
  ["audio", "AUDIO"],
]);

const onAttachmentsSelect = async (attachments: AttachmentLike[]) => {
  const medias: {
    url: string;
    cover?: string;
    displayName?: string;
    type?: string;
  }[] = attachments
    .map((attachment) => {
      if (typeof attachment === "string") {
        return {
          url: attachment,
          cover: attachment,
        };
      }
      if ("url" in attachment) {
        return {
          url: attachment.url,
          cover: attachment.url,
        };
      }
      if ("spec" in attachment) {
        return {
          url: attachment.status?.permalink,
          cover: attachment.status?.permalink,
          displayName: attachment.spec.displayName,
          type: attachment.spec.mediaType,
        };
      }
    })
    .filter(Boolean) as {
    url: string;
    cover?: string;
    displayName?: string;
    type?: string;
  }[];
  if (!formState.value.spec.content.medium) {
    formState.value.spec.content.medium = [];
  }
  medias.forEach((media) => {
    if (!addMediumVerify(media)) {
      return;
    }
    if (!media.type) {
      return;
    }
    const fileType = media.type.split("/")[0];
    formState.value.spec.content.medium?.push({
      type: mediumWhitelist.get(fileType),
      url: media.url,
      originType: media.type,
    } as MomentMedia);
  });
};

const saveDisable = computed(() => {
  if (saving.value || emotionLoading.value) {
    return true;
  }
  if (normalizeEmotion(formState.value.spec.emotion)) {
    return false;
  }
  const medium = formState.value.spec.content.medium;
  if (medium !== undefined && medium.length > 0 && medium.length <= 9) {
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

const removeMedium = (media: MomentMedia) => {
  const formMedium = formState.value.spec.content.medium;
  if (!formMedium) {
    return;
  }
  const index: number = formMedium.indexOf(media);
  if (index > -1) {
    formMedium.splice(index, 1);
  }
};

const handlerCancel = () => {
  emit("cancel");
};

const uploadMediumNum = 9;

const addMediumVerify = (media?: {
  url: string;
  cover?: string;
  displayName?: string;
  type?: string;
}) => {
  const formMedium = formState.value.spec.content.medium;
  if (!formMedium || formMedium.length == 0) {
    return true;
  }

  if (formMedium.length >= uploadMediumNum) {
    Toast.warning("最多允许添加 " + uploadMediumNum + " 个附件");
    return false;
  }

  if (media) {
    const hasDuplicate = formMedium.some((item) => item.url === media.url);
    if (hasDuplicate) {
      Toast.warning("已过滤重复添加的附件");
      return false;
    }
  }

  return true;
};

function handleToggleVisible() {
  // @unocss-skip-start
  const { visible: currentVisible } = formState.value.spec;
  // @unocss-skip-end
  formState.value.spec.visible = currentVisible === "PUBLIC" ? "PRIVATE" : "PUBLIC";
}

function handleExpandDrawer() {
  emit("expand-drawer", {
    moment: cloneDeep(formState.value),
    releaseTime: releaseTime.value ? new Date(releaseTime.value.getTime()) : null,
    showToolbar: showToolbar.value,
  });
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
  if (event.key === "Escape" && isUpdateMode.value && !props.inDrawer) {
    event.preventDefault();
    handlerCancel();
  }
}

defineExpose({
  reset: handleReset,
});
</script>

<template>
  <VCard
    flush
    overflow="visible"
    class=":uno: shrink transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20"
  >
    <AttachmentSelectorModal
      v-if="attachmentSelectorModal"
      v-permission="['system:attachments:view']"
      :min="1"
      :max="9"
      :accepts="accepts"
      @select="onAttachmentsSelect"
      @close="attachmentSelectorModal = false"
    />
    <TextEditor
      ref="editorRef"
      v-model:raw="formState.spec.content.raw"
      v-model:html="formState.spec.content.html"
      v-model:isEmpty="isEditorEmpty"
      :show-toolbar="showToolbar"
      :autofocus="autofocus || (isUpdateMode ? 'end' : false)"
      :min-height="inDrawer ? 'tall' : isUpdateMode ? 'compact' : 'default'"
      :tag-query-fetch="useConsoleTagQueryFetch"
      summary-query-key="plugin:moments:summary"
      tabindex="-1"
      @keydown="handleKeydown"
    />

    <div
      v-if="formState.spec.content.medium?.length"
      class=":uno: px-3.5 pb-2.5 flex flex-wrap gap-2 items-center"
    >
      <ul class=":uno: m-0 p-0 list-none flex flex-wrap gap-2" role="list">
        <li
          v-for="(media, index) in formState.spec.content.medium"
          :key="`${media.url}-${index}`"
          class=":uno: border border-border rounded-base size-18 overflow-hidden"
        >
          <MediaCard :media="media" @remove="removeMedium" />
        </li>
      </ul>
      <span class=":uno: text-control-xs text-foreground-muted tabular-nums">
        {{ formState.spec.content.medium.length }} / {{ uploadMediumNum }}
      </span>
    </div>

    <div
      v-if="normalizedEmotion"
      class=":uno: text-control-xs text-foreground-muted px-3.5 pb-2.5 flex flex-wrap gap-2 items-center"
    >
      <VTag v-if="normalizedEmotion.mood" color="primary" variant="soft" size="sm" rounded>
        {{ normalizedEmotion.mood }}
      </VTag>
      <span v-if="normalizedEmotion.weather" class=":uno: inline-flex gap-1 items-center">
        <LucideCloudSun class=":uno: shrink-0 size-3.5" aria-hidden="true" />
        {{ normalizedEmotion.weather }}
      </span>
      <span v-if="normalizedEmotion.location" class=":uno: inline-flex gap-1 items-center">
        <LucideMapPin class=":uno: shrink-0 size-3.5" aria-hidden="true" />
        {{ normalizedEmotion.location }}
      </span>
    </div>

    <div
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
            <LucideHash />
          </template>
        </VButton>
        <VButton
          v-permission="['system:attachments:view']"
          size="sm"
          :variant="formState.spec.content.medium?.length ? 'soft' : 'ghost'"
          :color="formState.spec.content.medium?.length ? 'primary' : 'neutral'"
          shape="circle"
          label="添加图片、视频或音频附件"
          @click="addMediumVerify() && (attachmentSelectorModal = true)"
        >
          <template #icon>
            <IconImageAddLine />
          </template>
        </VButton>
        <EmotionAttachmentEditor
          v-model="formState.spec.emotion"
          :disabled="saving"
          @update:loading="emotionLoading = $event"
        />
        <VButton
          v-if="!inDrawer"
          size="sm"
          variant="ghost"
          shape="circle"
          label="在侧边栏中放大编辑"
          @click="handleExpandDrawer"
        >
          <template #icon>
            <LucideMaximize2 />
          </template>
        </VButton>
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
