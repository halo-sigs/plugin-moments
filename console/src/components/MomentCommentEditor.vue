<script setup lang="ts">
import {
  selectCommentEditorProvider,
  useCommentProviders,
} from "@/composables/use-comment-providers";
import { VLoading } from "@halo-dev/components";
import { computed, useTemplateRef } from "vue";

interface FocusableEditorInstance {
  focus?: () => void;
  $el?: unknown;
}

interface FocusableElement extends HTMLElement {
  setFocus?: () => void;
}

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

const editorRef = useTemplateRef<FocusableEditorInstance>("editor");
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

function focus() {
  if (props.disabled) {
    return;
  }
  if (typeof editorRef.value?.focus === "function") {
    editorRef.value.focus();
    return;
  }
  const rootEl = editorRef.value?.$el;
  if (!(rootEl instanceof HTMLElement)) {
    return;
  }
  const focusableEl = rootEl as FocusableElement;
  if (typeof focusableEl.setFocus === "function") {
    focusableEl.setFocus();
    return;
  }
  focusableEl.focus();
}

defineExpose({
  focus,
});

function handleUpdate(value: { content: string; characterCount: number }) {
  emit("update", value);
}

function handleKeydownCapture(event: KeyboardEvent) {
  if (event.isComposing || props.disabled) {
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    emit("submit");
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || props.disabled) {
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    emit("cancel");
  }
}
</script>

<template>
  <div
    class=":uno: moment-comment-editor-host min-w-0"
    :class="{ ':uno: opacity-60 pointer-events-none': disabled }"
    :inert="disabled"
    @keydown.capture="handleKeydownCapture"
    @keydown="handleKeydown"
  >
    <div v-if="isLoading" class=":uno: py-4">
      <VLoading />
    </div>
    <component
      :is="activeProvider.component"
      v-else
      ref="editor"
      v-bind="editorProps"
      @update="handleUpdate"
    />
  </div>
</template>
