<script lang="ts" setup>
import type { useTagQueryFetchProps } from "@/composables/use-tag";
import { VFilterDropdown, type FilterDropdownValue } from "@halo-dev/components";
import type { UseQueryReturnType } from "@tanstack/vue-query";
import { computed, ref } from "vue";

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    label?: string;
    tagQueryFetch: (
      props: useTagQueryFetchProps
    ) => UseQueryReturnType<unknown, unknown>;
  }>(),
  {
    modelValue: undefined,
    label: "标签",
  }
);

const emit = defineEmits<{
  (event: "update:modelValue", value?: string): void;
}>();

const keyword = ref<string | undefined>(undefined);
const { data: tags, isLoading } = props.tagQueryFetch({ keyword });

const options = computed(() => {
  const results = (tags.value as string[] | undefined) || [];
  return results.map((tag) => ({
    label: tag,
    value: tag,
  }));
});

function handleSearch(value: string) {
  keyword.value = value || undefined;
}

function handleUpdate(value?: FilterDropdownValue) {
  emit("update:modelValue", typeof value === "string" ? value : undefined);
}
</script>

<template>
  <VFilterDropdown
    :model-value="modelValue"
    :label="label"
    :options="options"
    :loading="isLoading"
    :selected-label="modelValue"
    :show-clear-option="true"
    clear-label="全部"
    remote-search
    searchable
    search-placeholder="搜索标签"
    empty-text="暂无标签"
    panel-width="20rem"
    @search="handleSearch"
    @update:model-value="handleUpdate"
  />
</template>
