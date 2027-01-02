<script setup lang="ts">
import { onMounted, shallowRef, useTemplateRef, watch } from "vue";

const props = withDefaults(
  defineProps<{
    autoFocus?: boolean;
    initialContent?: string;
    placeholder?: string;
    disabled?: boolean;
  }>(),
  {
    autoFocus: false,
    initialContent: "",
    placeholder: "",
    disabled: false,
  }
);

const emit = defineEmits<{
  (event: "update", value: { content: string; characterCount: number }): void;
}>();

const raw = shallowRef(props.initialContent);
const textareaRef = useTemplateRef<HTMLTextAreaElement>("textarea");

function focus() {
  textareaRef.value?.focus();
}

defineExpose({
  focus,
});

onMounted(() => {
  if (props.autoFocus) {
    focus();
  }
});

watch(
  () => props.initialContent,
  (nextValue) => {
    if (nextValue !== raw.value) {
      raw.value = nextValue;
    }
  }
);

watch(raw, (value) => {
  emit("update", {
    content: value,
    characterCount: value.length,
  });
});
</script>

<template>
  <div
    class=":uno: p-2.5 border border-border-strong rounded-base bg-surface transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15"
  >
    <textarea
      ref="textarea"
      v-model="raw"
      rows="3"
      :disabled="disabled"
      :placeholder="placeholder"
      class=":uno: text-control-sm text-foreground leading-[1.55] border-0 bg-transparent max-h-60 w-full block resize-y placeholder:text-foreground-muted focus:outline-hidden"
    ></textarea>
  </div>
</template>
