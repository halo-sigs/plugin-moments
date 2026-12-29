<script setup lang="ts">
import {
  MAX_MOMENT_MEDIA_COUNT,
  MOMENT_MEDIA_ACCEPTS,
  MOMENT_MEDIA_INPUT_ACCEPT,
} from "@/utils/moment-media";
import {
  IconFolder,
  IconImageAddLine,
  IconUpload,
  Toast,
  VButton,
  VDropdown,
  VDropdownItem,
} from "@halo-dev/components";
import type { AttachmentLike } from "@halo-dev/ui-shared";
import { computed, shallowRef, useTemplateRef } from "vue";

const {
  canUpload,
  canSelect,
  active = false,
  disabled = false,
  remainingSlots,
  maxCount = MAX_MOMENT_MEDIA_COUNT,
} = defineProps<{
  canUpload: boolean;
  canSelect: boolean;
  active?: boolean;
  disabled?: boolean;
  remainingSlots: number;
  maxCount?: number;
}>();

const emit = defineEmits<{
  selectFiles: [files: File[]];
  selectAttachments: [attachments: AttachmentLike[]];
}>();

const fileInputRef = useTemplateRef<HTMLInputElement>("fileInput");
const attachmentSelectorModal = shallowRef(false);

const canUseMedia = computed(() => canUpload || canSelect);
const showMenu = computed(() => canUpload && canSelect);
const accepts = [...MOMENT_MEDIA_ACCEPTS];

function ensureRemainingSlots(): boolean {
  if (disabled) {
    return false;
  }
  if (remainingSlots <= 0) {
    Toast.warning(`最多允许添加 ${maxCount} 个附件`);
    return false;
  }
  return true;
}

function handleUploadClick() {
  if (!canUpload || !ensureRemainingSlots()) {
    return;
  }
  fileInputRef.value?.click();
}

function handleSelectFromLibraryClick() {
  if (!canSelect || !ensureRemainingSlots()) {
    return;
  }
  attachmentSelectorModal.value = true;
}

function handleSingleTriggerClick() {
  if (canUpload) {
    handleUploadClick();
    return;
  }
  if (canSelect) {
    handleSelectFromLibraryClick();
  }
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement | null;
  if (!input?.files?.length) {
    return;
  }
  const files = Array.from(input.files);
  input.value = "";
  emit("selectFiles", files);
}

function handleAttachmentsSelect(attachments: AttachmentLike[]) {
  emit("selectAttachments", attachments);
}
</script>

<template>
  <div v-if="canUseMedia" class=":uno: inline-flex items-center">
    <input
      v-if="canUpload"
      ref="fileInput"
      type="file"
      multiple
      :accept="MOMENT_MEDIA_INPUT_ACCEPT"
      class=":uno: hidden"
      @change="handleFileChange"
    />

    <AttachmentSelectorModal
      v-if="canSelect && attachmentSelectorModal"
      :min="1"
      :max="Math.max(1, remainingSlots)"
      :accepts="accepts"
      @select="handleAttachmentsSelect"
      @close="attachmentSelectorModal = false"
    />

    <VDropdown v-if="showMenu" placement="bottom-start" :triggers="disabled ? [] : ['click']">
      <VButton
        size="sm"
        :variant="active ? 'soft' : 'ghost'"
        :color="active ? 'primary' : 'neutral'"
        shape="circle"
        :disabled="disabled"
        label="添加图片、视频或音频媒体"
      >
        <template #icon>
          <IconImageAddLine aria-hidden="true" />
        </template>
      </VButton>
      <template #popper>
        <VDropdownItem :disabled="disabled" @click="handleUploadClick">
          <template #prefix-icon>
            <IconUpload aria-hidden="true" />
          </template>
          上传文件
        </VDropdownItem>
        <VDropdownItem :disabled="disabled" @click="handleSelectFromLibraryClick">
          <template #prefix-icon>
            <IconFolder aria-hidden="true" />
          </template>
          从附件库选择
        </VDropdownItem>
      </template>
    </VDropdown>

    <VButton
      v-else
      size="sm"
      :variant="active ? 'soft' : 'ghost'"
      :color="active ? 'primary' : 'neutral'"
      shape="circle"
      :disabled="disabled"
      :label="canUpload ? '上传图片、视频或音频文件' : '从附件库选择图片、视频或音频'"
      @click="handleSingleTriggerClick"
    >
      <template #icon>
        <IconImageAddLine aria-hidden="true" />
      </template>
    </VButton>
  </div>
</template>
