<script lang="ts" setup>
import type { MomentSummary } from "@/api";
import type { useTagQueryFetchProps } from "@/composables/use-tag";
import { useQueryClient, type UseQueryReturnType } from "@tanstack/vue-query";
import { useDebounce } from "@vueuse/core";
import { computed, nextTick, ref, toRef, watch, type PropType } from "vue";

interface SelectableTagItem {
  kind: "create" | "tag";
  name: string;
  count?: number;
  group: string;
}

interface HighlightSegment {
  text: string;
  match: boolean;
}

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
  summaryQueryKey: {
    type: String,
    default: undefined,
  },
});

const queryClient = useQueryClient();
const listContainerRef = ref<HTMLElement | null>(null);
const selectedIndex = ref(0);
const queryRef = toRef(props, "query");
const debouncedKeyword = useDebounce(queryRef, 120);

const { data: tags } = props.tagQueryFetch({
  keyword: debouncedKeyword,
});

const tagCountsMap = computed(() => {
  const map = new Map<string, number>();
  if (!props.summaryQueryKey) {
    return map;
  }
  const summaryCaches = queryClient.getQueriesData<MomentSummary>({
    queryKey: [props.summaryQueryKey],
  });
  for (const [, summary] of summaryCaches) {
    if (!summary?.tags) {
      continue;
    }
    for (const stat of summary.tags) {
      if (stat.name && !map.has(stat.name)) {
        map.set(stat.name, stat.count);
      }
    }
  }
  return map;
});

const allKnownTags = computed(() => {
  const merged = new Set<string>();
  for (const item of tags.value || []) {
    const trimmed = item.trim();
    if (trimmed) {
      merged.add(trimmed);
    }
  }
  for (const name of tagCountsMap.value.keys()) {
    const trimmed = name.trim();
    if (trimmed) {
      merged.add(trimmed);
    }
  }
  return Array.from(merged);
});

const trimmedQuery = computed(() => props.query.trim());

const canCreateTag = computed(() => {
  const q = trimmedQuery.value;
  if (!q || /[\s#]/.test(q)) {
    return false;
  }
  const lower = q.toLowerCase();
  return !allKnownTags.value.some((item) => item.toLowerCase() === lower);
});

const groupedSections = computed(() => {
  const counts = tagCountsMap.value;
  const qLower = trimmedQuery.value.toLowerCase();
  const matchedTags = allKnownTags.value.filter(
    (name) => !qLower || name.toLowerCase().includes(qLower)
  );

  matchedTags.sort((a, b) => {
    const countDiff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
    if (countDiff !== 0) {
      return countDiff;
    }
    return a.localeCompare(b, "zh-CN");
  });

  const groupMap = new Map<string, SelectableTagItem[]>();
  for (const name of matchedTags) {
    const slashIndex = name.indexOf("/");
    const group = slashIndex > 0 ? name.slice(0, slashIndex) : "独立标签";
    const list = groupMap.get(group);
    const entry: SelectableTagItem = {
      kind: "tag",
      name,
      count: counts.get(name),
      group,
    };
    if (list) {
      list.push(entry);
    } else {
      groupMap.set(group, [entry]);
    }
  }

  return Array.from(groupMap.entries())
    .sort(([a], [b]) => {
      if (a === "独立标签") {
        return 1;
      }
      if (b === "独立标签") {
        return -1;
      }
      return a.localeCompare(b, "zh-CN");
    })
    .map(([title, items]) => ({ title, items }));
});

const flatItems = computed<SelectableTagItem[]>(() => {
  const items: SelectableTagItem[] = [];
  for (const section of groupedSections.value) {
    items.push(...section.items);
  }
  if (canCreateTag.value) {
    items.push({
      kind: "create",
      name: trimmedQuery.value,
      group: "",
    });
  }
  return items;
});

const indexMap = computed(() => {
  const map = new Map<string, number>();
  flatItems.value.forEach((item, index) => {
    map.set(`${item.kind}:${item.name}`, index);
  });
  return map;
});

const createItemIndex = computed(() => getItemIndex("create", trimmedQuery.value));

watch(flatItems, (items) => {
  if (items.length === 0) {
    selectedIndex.value = 0;
    return;
  }
  if (selectedIndex.value >= items.length) {
    selectedIndex.value = 0;
  }
});

watch(trimmedQuery, () => {
  selectedIndex.value = 0;
});

function splitHighlight(text: string): HighlightSegment[] {
  const query = trimmedQuery.value;
  if (!query) {
    return [{ text, match: false }];
  }
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) {
    return [{ text, match: false }];
  }
  const result: HighlightSegment[] = [];
  if (index > 0) {
    result.push({ text: text.slice(0, index), match: false });
  }
  result.push({ text: text.slice(index, index + query.length), match: true });
  if (index + query.length < text.length) {
    result.push({ text: text.slice(index + query.length), match: false });
  }
  return result;
}

function getItemIndex(kind: "create" | "tag", name: string): number {
  return indexMap.value.get(`${kind}:${name}`) ?? -1;
}

function scrollToSelected() {
  nextTick(() => {
    const el = listContainerRef.value?.querySelector<HTMLElement>(
      `[data-tag-option-index="${selectedIndex.value}"]`
    );
    if (el) {
      el.scrollIntoView({
        block: "nearest",
      });
    }
  });
}

function selectByIndex(index: number) {
  const item = flatItems.value[index];
  if (item) {
    props.command(item.name);
  }
}

const onKeyDown = ({ event }: { event: KeyboardEvent }): boolean => {
  if (event.isComposing) {
    return false;
  }
  const total = flatItems.value.length;
  if (total === 0) {
    return false;
  }

  if (event.key === "ArrowUp" || (event.key === "k" && event.ctrlKey)) {
    selectedIndex.value = (selectedIndex.value + total - 1) % total;
    scrollToSelected();
    return true;
  }
  if (event.key === "ArrowDown" || (event.key === "j" && event.ctrlKey)) {
    selectedIndex.value = (selectedIndex.value + 1) % total;
    scrollToSelected();
    return true;
  }
  if (event.key === "Enter") {
    selectByIndex(selectedIndex.value);
    return true;
  }
  return false;
};

defineExpose({
  onKeyDown,
});
</script>

<template>
  <div>
    <div
      v-if="flatItems.length > 0"
      ref="listContainerRef"
      class=":uno: moment-tag-popover border border-border rounded-lg bg-surface-elevated w-68 shadow-lg overflow-hidden"
      role="listbox"
      aria-label="标签建议"
    >
      <div
        v-if="groupedSections.length > 0"
        class=":uno: p-1.5 overscroll-contain max-h-60 overflow-y-auto"
      >
        <template v-for="section in groupedSections" :key="section.title">
          <div class=":uno: text-[11px] text-foreground-subtle font-semibold px-2 pb-0.5 pt-1.5">
            {{ section.title }}
          </div>
          <button
            v-for="item in section.items"
            :key="item.name"
            type="button"
            role="option"
            :data-tag-option-index="getItemIndex('tag', item.name)"
            :aria-selected="selectedIndex === getItemIndex('tag', item.name)"
            class=":uno: text-control-xs px-2 py-1.5 text-left rounded-base border-none flex gap-2 w-full cursor-pointer transition-colors items-center justify-between"
            :class="
              selectedIndex === getItemIndex('tag', item.name)
                ? ':uno: bg-primary-soft text-primary-strong font-medium'
                : ':uno: bg-transparent text-foreground-secondary hover:bg-surface-hover hover:text-foreground'
            "
            @mouseenter="selectedIndex = getItemIndex('tag', item.name)"
            @mousedown.prevent="selectByIndex(getItemIndex('tag', item.name))"
          >
            <span class=":uno: flex gap-1.5 min-w-0 items-center">
              <span class=":uno: font-semibold opacity-60 shrink-0">#</span>
              <span class=":uno: truncate">
                <template v-for="(seg, segIdx) in splitHighlight(item.name)" :key="segIdx">
                  <span
                    v-if="seg.match"
                    class=":uno: text-primary-strong font-semibold underline underline-offset-2"
                  >
                    {{ seg.text }}
                  </span>
                  <template v-else>{{ seg.text }}</template>
                </template>
              </span>
            </span>
            <span
              v-if="item.count !== undefined"
              class=":uno: text-[11px] opacity-70 shrink-0 tabular-nums"
            >
              {{ item.count }}
            </span>
          </button>
        </template>
      </div>

      <div
        v-if="canCreateTag"
        class=":uno: p-1.5"
        :class="groupedSections.length > 0 ? ':uno: border-t border-border' : ''"
      >
        <button
          type="button"
          role="option"
          :data-tag-option-index="createItemIndex"
          :aria-selected="selectedIndex === createItemIndex"
          class=":uno: text-control-xs px-2 py-1.5 text-left rounded-base border-none flex gap-2 w-full cursor-pointer transition-colors items-center justify-between"
          :class="
            selectedIndex === createItemIndex
              ? ':uno: bg-primary-soft text-primary-strong font-medium'
              : ':uno: bg-transparent text-foreground-secondary hover:bg-surface-hover hover:text-foreground'
          "
          @mouseenter="selectedIndex = createItemIndex"
          @mousedown.prevent="selectByIndex(createItemIndex)"
        >
          <span class=":uno: flex gap-1.5 min-w-0 items-center">
            <span class=":uno: font-semibold shrink-0">+</span>
            <span class=":uno: truncate">创建标签 #{{ trimmedQuery }}</span>
          </span>
          <span class=":uno: text-[11px] opacity-75 shrink-0">新建</span>
        </button>
      </div>

      <div
        class=":uno: text-[11px] text-foreground-muted px-2.5 py-1.5 border-t border-border bg-surface-subtle flex items-center justify-between"
      >
        <span>↑↓ 选择 · ↵ 插入</span>
        <span>Esc 关闭</span>
      </div>
    </div>
  </div>
</template>
