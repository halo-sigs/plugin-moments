<script lang="ts" setup>
import type { useTagQueryFetchProps } from "@/composables/use-tag";
import type { UseQueryReturnType } from "@tanstack/vue-query";
import { ref, watch, type PropType } from "vue";

const props = defineProps({
  query: {
    type: String,
    required: true,
  },
  command: {
    type: Function as PropType<(tag: string) => void>,
    required: true,
  },
  tagQueryFetch: {
    type: Function as PropType<
      (props: useTagQueryFetchProps) => UseQueryReturnType<string[], unknown>
    >,
    required: true,
  },
});

const selectedIndex = ref(0);

const keyword = ref<string | undefined>(props.query);

const inputIntervalTime = 100;
const timeInterval = ref(-1);
const inputTimestamp = ref<number>(0);

const { data: tags } = props.tagQueryFetch({
  keyword,
});

const inputFilter = (newValue: string | undefined) => {
  if (Date.now() - inputTimestamp.value < inputIntervalTime) {
    inputTimestamp.value = Date.now();
    return;
  } else {
    inputTimestamp.value = Date.now();
    clearInterval(timeInterval.value);
    keyword.value = newValue;
  }
};

watch(props, (newValue) => {
  clearInterval(timeInterval.value);
  timeInterval.value = setInterval(() => inputFilter(newValue.query), inputIntervalTime);
});

// TODO: 滚动条会跟随外部滚动条一起移动，需要处理
const onKeyDown = ({ event }: { event: KeyboardEvent }) => {
  if (event.key === "ArrowUp" || (event.key === "k" && event.ctrlKey)) {
    handleKeyUp();
    return true;
  }
  if (event.key === "ArrowDown" || (event.key === "j" && event.ctrlKey)) {
    handleKeyDown();
    return true;
  }
  if (event.key === "Enter") {
    handleKeyEnter();
    return true;
  }
  return false;
};

const handleKeyUp = () => {
  if (!tags.value) return;
  selectedIndex.value = (selectedIndex.value + tags.value.length - 1) % tags.value.length;
  scrollToSelected();
};

const handleKeyDown = () => {
  if (!tags.value) return;
  selectedIndex.value = (selectedIndex.value + 1) % tags.value.length;
  scrollToSelected();
};

const handleKeyEnter = () => {
  handleSelectItem(selectedIndex.value);
};

const handleSelectItem = (index: number) => {
  if (!tags.value) return;
  const item = tags.value[index];
  if (item) {
    props.command(item);
  }
};

const scrollToSelected = () => {
  const selected = document.getElementById(`command-tag-item-${selectedIndex.value}`);
  if (selected) {
    selected.scrollIntoView({
      behavior: "smooth",
      // @unocss-skip-start
      block: "nearest",
      inline: "start",
      // @unocss-skip-end
    });
  }
};

defineExpose({
  onKeyDown,
});
</script>

<template>
  <div>
    <ul
      v-if="tags?.length"
      class=":uno: moment-tag-list p-1 rounded-md bg-surface-elevated max-h-72 w-52 shadow-md relative overflow-y-auto"
    >
      <li
        v-for="(tag, index) in tags"
        :id="`command-tag-item-${index}`"
        :key="index"
        :class="{ ':uno: is-selected': index === selectedIndex }"
        class=":uno: group p-1 rounded-base flex flex-row gap-4 items-center hover:bg-surface-hover"
        @click="handleSelectItem(index)"
      >
        <span
          class=":uno: post-text text-control-xs text-foreground-secondary group-hover:text-foreground group-hover:font-[500]"
        >
          {{ tag }}
        </span>
      </li>
    </ul>
  </div>
</template>
<style lang="scss">
@layer halo-plugins.PluginMoments {
  .moment-tag-list .group.is-selected {
    background-color: var(--ui-color-surface-selected);
  }

  .moment-tag-list .group.is-selected .post-text {
    color: var(--ui-color-foreground);
    font-weight: 500;
  }
}
</style>
