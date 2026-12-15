<script lang="ts" setup>
import { momentsConsoleApiClient } from "@/api";
import MomentEdit from "@/components/MomentEdit.vue";
import MomentItem from "@/components/MomentItem.vue";
import TagFilterDropdown from "@/components/TagFilterDropdown.vue";
import { useConsoleTagQueryFetch } from "@/composables/use-tag";
import { usePluginShikiScriptLoader } from "@/plugin-supports/shiki/use-plugin-shiki-script-loader";
import {
  type DateRangeValue,
  type FilterDropdownValue,
  IconExternalLinkLine,
  VButton,
  VCard,
  VEmpty,
  VFilterBar,
  VFilterDateRangeDropdown,
  VFilterDropdown,
  VLoading,
  VPageHeader,
  VPagination,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQuery } from "@tanstack/vue-query";
import { useRouteQuery } from "@vueuse/router";
import { computed, provide, ref, watch } from "vue";
import MingcuteMomentsLine from "~icons/mingcute/moment-line";

const tag = useRouteQuery<string>("tag");
const selectedApprovedStatus = useRouteQuery<string | undefined, boolean | undefined>(
  "approved",
  undefined,
  {
    transform: (value) => {
      if (value === undefined || value === null) return undefined;
      return typeof value === "string" ? value === "true" : value;
    },
  }
);

const page = ref(1);
const size = ref(20);
const total = ref(0);
const totalPages = ref(1);
const hasPrevious = ref(false);
const hasNext = ref(false);

const keyword = ref("");
const momentsRangeTime = ref<DateRangeValue>();

const approvedStatusOptions = [
  { label: "已审核", value: true },
  { label: "待审核", value: false },
];

function handleApprovedStatusChange(value?: FilterDropdownValue) {
  selectedApprovedStatus.value = typeof value === "boolean" ? value : undefined;
}

function dateRangePreset(startOffset: number, endOffset = 0): DateRangeValue {
  const start = utils.date.dayjs().subtract(startOffset, "day");
  const end = utils.date.dayjs().subtract(endOffset, "day");
  return {
    start: start.format("YYYY-MM-DD"),
    end: end.format("YYYY-MM-DD"),
  };
}

const datePresets = [
  { label: "今天", value: () => dateRangePreset(0) },
  { label: "昨天", value: () => dateRangePreset(1, 1) },
  { label: "最近 7 天", value: () => dateRangePreset(6) },
  { label: "最近 30 天", value: () => dateRangePreset(29) },
];

const startDate = computed(() => {
  const date = momentsRangeTime.value?.start;

  if (!date) {
    return;
  }

  return utils.date.dayjs(date).startOf("day").toISOString();
});
const endDate = computed(() => {
  const endTime = momentsRangeTime.value?.end;

  if (!endTime) {
    return;
  }

  return utils.date.dayjs(endTime).endOf("day").toISOString();
});

const {
  data: moments,
  isLoading,
  refetch,
} = useQuery({
  queryKey: [
    "plugin:moments:list",
    page,
    size,
    selectedApprovedStatus,
    startDate,
    endDate,
    keyword,
    tag,
  ],
  queryFn: async () => {
    const { data } = await momentsConsoleApiClient.moment.listMoments({
      page: page.value,
      size: size.value,
      approved: selectedApprovedStatus.value,
      keyword: keyword.value,
      startDate: startDate.value,
      endDate: endDate.value,
      tag: tag.value,
    });

    total.value = data.total;
    totalPages.value = data.totalPages;
    hasNext.value = data.hasNext;
    hasPrevious.value = data.hasPrevious;
    return data.items;
  },
  refetchInterval: (data) => {
    const hasDeletingData = data?.some((moment) => {
      return !!moment.moment.metadata.deletionTimestamp;
    });
    return hasDeletingData ? 1000 : false;
  },
  refetchOnWindowFocus: false,
});

function updateTagQuery(tagQuery: string) {
  tag.value = tagQuery;
}

provide("tag", {
  tag: tag.value,
  updateTagQuery,
});

watch([tag, selectedApprovedStatus, momentsRangeTime], () => {
  page.value = 1;
  size.value = 20;
});

const handleJumpToFrontDesk = () => {
  window.open("/moments", "_blank");
};

usePluginShikiScriptLoader();
</script>
<template>
  <VPageHeader title="瞬间">
    <template #icon>
      <MingcuteMomentsLine />
    </template>
    <template #actions>
      <VButton @click="handleJumpToFrontDesk" size="sm" variant="ghost">
        <template #icon>
          <IconExternalLinkLine />
        </template>
        跳转到前台
      </VButton>
    </template>
  </VPageHeader>
  <VCard class=":uno: m-0 flex-1 md:m-4">
    <div class=":uno: mx-auto px-4 max-w-4xl md:px-8">
      <div class=":uno: moments-content my-2 flex flex-col space-y-2 md:my-4">
        <MomentEdit />

        <div class=":uno: moment-header pb-2 pt-8">
          <VFilterBar clear-label="重置">
            <TagFilterDropdown v-model="tag" :tag-query-fetch="useConsoleTagQueryFetch" />
            <VFilterDropdown
              :model-value="selectedApprovedStatus"
              label="状态"
              :options="approvedStatusOptions"
              :show-clear-option="true"
              clear-label="全部"
              @update:model-value="handleApprovedStatusChange"
            />
            <VFilterDateRangeDropdown
              v-model="momentsRangeTime"
              label="日期"
              locale="zh-CN"
              :presets="datePresets"
            />
          </VFilterBar>
        </div>

        <VLoading v-if="isLoading" />

        <Transition v-else appear name="fade">
          <ul
            v-if="moments && moments.length > 0"
            class=":uno: flex flex-col box-border space-y-2"
            role="list"
          >
            <li v-for="moment in moments" :key="moment.moment.metadata.name">
              <MomentItem
                :key="moment.moment.metadata.name"
                :listed-moment="moment"
                @remove="refetch()"
              />
            </li>
          </ul>
          <VEmpty v-else size="sm" title="暂无数据" />
        </Transition>

        <div v-if="hasPrevious || hasNext" class=":uno: my-5 flex justify-center">
          <VPagination
            v-model:page="page"
            v-model:size="size"
            :total="total"
            :size-options="[20, 30, 50, 100]"
          />
        </div>
      </div>
    </div>
  </VCard>
</template>
