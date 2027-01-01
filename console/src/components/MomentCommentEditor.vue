<script setup lang="ts">
import {
  selectCommentEditorProvider,
  useCommentProviders,
} from "@/composables/use-comment-providers";
import { VLoading } from "@halo-dev/components";
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    autoFocus?: boolean;
    initialContent?: string;
    placeholder?: string;
    disabled?: boolean;
  }>(),
  {
    autoFocus: false,
    initialContent: undefined,
    placeholder: "",
    disabled: false,
  }
);

const emit = defineEmits<{
  (event: "update", value: { content: string; characterCount: number }): void;
  (event: "submit"): void;
  (event: "cancel"): void;
}>();

const { editorProvider, isLoading } = useCommentProviders();

const activeProvider = computed(() =>
  selectCommentEditorProvider(editorProvider.value, props.initialContent)
);

const editorProps = computed(() => {
  if (activeProvider.value.isCustom) {
    return {
      autoFocus: props.autoFocus,
      initialContent: props.initialContent,
    };
  }
  return {
    autoFocus: props.autoFocus,
    initialContent: props.initialContent ?? "",
    placeholder: props.placeholder,
    disabled: props.disabled,
  };
});

function handleUpdate(value: { content: string; characterCount: number }) {
  emit("update", value);
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || props.disabled) {
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    emit("cancel");
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault();
    emit("submit");
  }
}
</script>

<template>
  <div
    class=":uno: moment-comment-editor-host min-w-0"
    :class="{ ':uno: opacity-60 pointer-events-none': disabled }"
    @keydown="handleKeydown"
  >
    <div v-if="isLoading" class=":uno: py-4">
      <VLoading />
    </div>
    <component :is="activeProvider.component" v-else v-bind="editorProps" @update="handleUpdate" />
  </div>
</template>
