<script lang="ts" setup>
import { fetchMomentsSummary, momentsConsoleApiClient, momentsCoreApiClient } from "@/api";
import type { ListedMoment } from "@/api/generated";
import MomentEdit, { type MomentComposerDraft } from "@/components/MomentEdit.vue";
import MomentInsightsSidebar, {
  type HeatmapDateRange,
} from "@/components/MomentInsightsSidebar.vue";
import MomentItem from "@/components/MomentItem.vue";
import { usePluginShikiScriptLoader } from "@/plugin-supports/shiki/use-plugin-shiki-script-loader";
import { formatLocalDateKey, isLeapYear, resolvePeriodEndDate } from "@/utils/moment-insights";
import {
  Dialog,
  IconDeleteBin,
  IconExternalLinkLine,
  IconEye,
  IconEyeOff,
  IconImageAddLine,
  Toast,
  VButton,
  VCard,
  VDateRangePickerPanel,
  VDrawer,
  VEmpty,
  VFilterBarItem,
  VFilterDateRangeDropdown,
  VListToolbar,
  VLoading,
  VPageHeader,
  VPageShell,
  VPagination,
  VSegmentedControl,
  VTag,
  type DateRangeValue,
  type ListToolbarAction,
  type SegmentedControlOption,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { useDebounce, useMediaQuery } from "@vueuse/core";
import { useRouteQuery } from "@vueuse/router";
import { chunk } from "es-toolkit";
import { computed, markRaw, provide, ref, watch } from "vue";
import LucideCalendar from "~icons/lucide/calendar";
import LucideCheck from "~icons/lucide/check";
import MingcuteMomentsLine from "~icons/mingcute/moment-line";

type StatusFilter = "all" | "public" | "private" | "pending";

const queryClient = useQueryClient();

const tag = useRouteQuery<string | undefined>("tag", undefined);
const statusFilter = useRouteQuery<StatusFilter>("status", "all", {
  transform: (value) => {
    if (value === "public" || value === "private" || value === "pending") {
      return value;
    }
    return "all";
  },
});
const hasMediaOnly = useRouteQuery<string | undefined, boolean>("hasMedia", undefined, {
  transform: (value) => value === "true",
});
const keyword = useRouteQuery<string>("keyword", "");
const debouncedKeyword = useDebounce(keyword, 300);
const isCompactViewport = useMediaQuery("(max-width: 639px)");

const page = ref(1);
const size = ref(20);
const total = ref(0);
const hasPrevious = ref(false);
const hasNext = ref(false);
const momentsRangeTime = ref<DateRangeValue>();
const selectedDate = ref<string | undefined>(undefined);
const selectedNames = ref<string[]>([]);
const rhythmMode = ref<"daily" | "yearly">("daily");
const rhythmPeriodOffset = ref(0);
const rhythmYear = ref(new Date().getFullYear());

// On-demand magnification drawers (editing/comments stay inline by default)
const topComposerRef = ref<{ reset?: () => void } | null>(null);
const focusComposeDrawerVisible = ref(false);
const focusComposeDraft = ref<MomentComposerDraft | undefined>(undefined);
const commentsDrawerVisible = ref(false);
const commentsDrawerSubjectRefKey = ref<string>("");
const insightsDrawerVisible = ref(false);

const canManage = computed(() => utils.permission.has(["plugin:moments:manage"]));

const clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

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

const effectiveDateRange = computed<DateRangeValue | undefined>(() => {
  if (selectedDate.value) {
    return {
      start: selectedDate.value,
      end: selectedDate.value,
    };
  }
  return momentsRangeTime.value;
});

const startDate = computed(() => {
  const date = effectiveDateRange.value?.start;
  if (!date) {
    return undefined;
  }
  return utils.date.dayjs(date).startOf("day").toISOString();
});

const endDate = computed(() => {
  const endTime = effectiveDateRange.value?.end;
  if (!endTime) {
    return undefined;
  }
  return utils.date.dayjs(endTime).endOf("day").toISOString();
});

const queryApproved = computed<boolean | undefined>(() => {
  if (statusFilter.value === "pending") {
    return false;
  }
  if (statusFilter.value === "public") {
    return true;
  }
  return undefined;
});

const queryVisible = computed<"PUBLIC" | "PRIVATE" | undefined>(() => {
  if (statusFilter.value === "public") {
    return "PUBLIC";
  }
  if (statusFilter.value === "private") {
    return "PRIVATE";
  }
  return undefined;
});

const summaryWindowParams = computed(() => {
  if (rhythmMode.value === "yearly") {
    const year = rhythmYear.value;
    return {
      days: isLeapYear(year) ? 366 : 365,
      endDate: `${year}-12-31`,
    };
  }
  if (rhythmPeriodOffset.value === 0) {
    return {
      days: 84,
      endDate: undefined,
    };
  }
  return {
    days: 84,
    endDate: formatLocalDateKey(resolvePeriodEndDate(12, rhythmPeriodOffset.value)),
  };
});

const activeHeatmapRange = computed<HeatmapDateRange | undefined>(() => {
  if (selectedDate.value) {
    return {
      start: selectedDate.value,
      end: selectedDate.value,
    };
  }
  if (momentsRangeTime.value?.start && momentsRangeTime.value?.end) {
    return {
      start: momentsRangeTime.value.start,
      end: momentsRangeTime.value.end,
    };
  }
  return undefined;
});

const {
  data: summary,
  isLoading: isSummaryLoading,
  refetch: refetchSummary,
} = useQuery({
  queryKey: ["plugin:moments:summary", clientTimezone, summaryWindowParams],
  queryFn: async () => {
    const { data } = await fetchMomentsSummary({
      days: summaryWindowParams.value.days,
      timezone: clientTimezone,
      endDate: summaryWindowParams.value.endDate,
    });
    return data;
  },
  keepPreviousData: true,
  refetchOnWindowFocus: false,
});

const {
  data: moments,
  isLoading,
  isFetching,
  refetch,
} = useQuery<ListedMoment[]>({
  queryKey: [
    "plugin:moments:list",
    page,
    size,
    queryApproved,
    queryVisible,
    hasMediaOnly,
    startDate,
    endDate,
    debouncedKeyword,
    tag,
  ],
  queryFn: async () => {
    const requestOptions = hasMediaOnly.value ? { params: { hasMedia: true } } : undefined;
    const { data } = await momentsConsoleApiClient.moment.listMoments(
      {
        page: page.value,
        size: size.value,
        approved: queryApproved.value,
        visible: queryVisible.value,
        keyword: debouncedKeyword.value.trim() || undefined,
        startDate: startDate.value,
        endDate: endDate.value,
        tag: tag.value || undefined,
      },
      requestOptions
    );

    total.value = data.total;
    hasNext.value = data.hasNext;
    hasPrevious.value = data.hasPrevious;
    return data.items;
  },
  refetchInterval: (data) => {
    const hasDeletingData = data?.some((moment) => !!moment.moment.metadata.deletionTimestamp);
    return hasDeletingData ? 1000 : false;
  },
  refetchOnWindowFocus: false,
});

const statusOptions = computed<SegmentedControlOption<StatusFilter>[]>(() => [
  { label: "全部", value: "all", badge: summary.value?.total },
  { label: "公开", value: "public", badge: summary.value?.publicCount },
  { label: "私有", value: "private", badge: summary.value?.privateCount },
  { label: "待审核", value: "pending", badge: summary.value?.pendingCount },
]);

const statusFilterSummary = computed(() => {
  if (statusFilter.value === "all") {
    return undefined;
  }
  return statusOptions.value.find((option) => option.value === statusFilter.value)?.label;
});

const dateRangeSummary = computed(() => {
  const range = effectiveDateRange.value;
  if (!range?.start) {
    return undefined;
  }
  const { start, end } = range;
  if (!end) {
    return `${start} ~ …`;
  }
  if (start === end) {
    return start;
  }
  if (start.slice(0, 4) === end.slice(0, 4)) {
    return `${start} ~ ${end.slice(5)}`;
  }
  return `${start} ~ ${end}`;
});

const hasDateFilter = computed(
  () => Boolean(selectedDate.value) || Boolean(momentsRangeTime.value?.start)
);

const hasFilterChips = computed(
  () => Boolean(tag.value) || hasDateFilter.value || hasMediaOnly.value
);

const hasActiveFilters = computed(
  () => hasFilterChips.value || statusFilter.value !== "all" || Boolean(keyword.value.trim())
);

function updateTagQuery(tagQuery: string) {
  tag.value = tagQuery || undefined;
}

provide("tag", {
  tag,
  updateTagQuery,
});

watch([tag, statusFilter, hasMediaOnly, momentsRangeTime, selectedDate, debouncedKeyword], () => {
  page.value = 1;
});

watch(
  () => moments.value,
  (items) => {
    if (!items || selectedNames.value.length === 0) {
      return;
    }
    const visibleNames = new Set(items.map((item) => item.moment.metadata.name));
    const retained = selectedNames.value.filter((name) => visibleNames.has(name));
    if (retained.length !== selectedNames.value.length) {
      selectedNames.value = retained;
    }
  }
);

function refreshAll() {
  return Promise.all([refetch(), refetchSummary()]);
}

function resetAllFilters() {
  tag.value = undefined;
  statusFilter.value = "all";
  hasMediaOnly.value = false;
  selectedDate.value = undefined;
  momentsRangeTime.value = undefined;
  keyword.value = "";
}

function handleRangeChange(range?: DateRangeValue) {
  selectedDate.value = undefined;
  momentsRangeTime.value = range;
}

function handleCompactRangeChange(range: DateRangeValue | undefined, close: () => void) {
  handleRangeChange(range);
  if (range?.start && range?.end) {
    close();
  }
}

function handleSelectHeatmapRange(range?: HeatmapDateRange) {
  if (!range) {
    selectedDate.value = undefined;
    momentsRangeTime.value = undefined;
    return;
  }
  if (range.start === range.end) {
    momentsRangeTime.value = undefined;
    selectedDate.value = range.start;
    return;
  }
  selectedDate.value = undefined;
  momentsRangeTime.value = {
    start: range.start,
    end: range.end,
  };
}

function handleSelectTag(nextTag?: string) {
  tag.value = nextTag;
  insightsDrawerVisible.value = false;
}

function handleToggleHasMedia() {
  hasMediaOnly.value = !hasMediaOnly.value;
}

function handleSelectStatus(nextStatus: StatusFilter) {
  statusFilter.value = nextStatus;
}

// Selection & batch actions
function handleToggleSelect(name: string) {
  if (selectedNames.value.includes(name)) {
    selectedNames.value = selectedNames.value.filter((item) => item !== name);
    return;
  }
  selectedNames.value = [...selectedNames.value, name];
}

function handleSelectAllChange(checked: boolean) {
  if (!checked) {
    selectedNames.value = [];
    return;
  }
  selectedNames.value = (moments.value || []).map((item) => item.moment.metadata.name);
}

async function runBatchPatch(
  path: "/spec/approved" | "/spec/visible",
  value: boolean | "PUBLIC" | "PRIVATE",
  successMessage: string
) {
  if (selectedNames.value.length === 0) {
    return;
  }
  try {
    const groups = chunk(selectedNames.value, 5);
    for (const group of groups) {
      await Promise.all(
        group.map((name) =>
          momentsCoreApiClient.moment.patchMoment({
            name,
            jsonPatchInner: [{ op: "add", path, value }],
          })
        )
      );
    }
    selectedNames.value = [];
    Toast.success(successMessage);
    await refreshAll();
  } catch (error) {
    console.error("Batch patch moments failed", error);
  }
}

function handleBatchDelete() {
  if (selectedNames.value.length === 0) {
    return;
  }
  const count = selectedNames.value.length;
  Dialog.warning({
    title: `确定要删除选中的 ${count} 条瞬间吗？`,
    description: "删除后将无法恢复，请谨慎操作。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        const groups = chunk(selectedNames.value, 5);
        for (const group of groups) {
          await Promise.all(
            group.map((name) => momentsCoreApiClient.moment.deleteMoment({ name }))
          );
        }
        selectedNames.value = [];
        Toast.success("批量删除成功");
        queryClient.invalidateQueries({ queryKey: ["moments-tags"] });
        await refreshAll();
      } catch (error) {
        console.error("Batch delete moments failed", error);
      }
    },
  });
}

const batchActions = computed<ListToolbarAction[]>(() => {
  if (!canManage.value) {
    return [];
  }
  return [
    {
      label: "批量审核通过",
      color: "primary",
      variant: "soft",
      icon: markRaw(LucideCheck),
      onClick: () => runBatchPatch("/spec/approved", true, "已批量审核通过"),
    },
    {
      label: "设为公开",
      icon: markRaw(IconEye),
      onClick: () => runBatchPatch("/spec/visible", "PUBLIC", "已批量设为公开可见"),
    },
    {
      label: "设为私有",
      icon: markRaw(IconEyeOff),
      onClick: () => runBatchPatch("/spec/visible", "PRIVATE", "已批量设为私有访问"),
    },
    {
      label: "批量删除",
      color: "danger",
      variant: "soft",
      icon: markRaw(IconDeleteBin),
      onClick: handleBatchDelete,
    },
  ];
});

// On-demand drawer handlers
function handleOpenFocusCompose(draft: MomentComposerDraft) {
  focusComposeDraft.value = draft;
  focusComposeDrawerVisible.value = true;
}

function handleFocusComposeUpdated() {
  const createdFromTopComposer = !focusComposeDraft.value?.moment.metadata.creationTimestamp;
  focusComposeDrawerVisible.value = false;
  focusComposeDraft.value = undefined;
  if (createdFromTopComposer) {
    topComposerRef.value?.reset?.();
  }
}

function handleOpenCommentsDrawer(payload: { momentName: string; subjectRefKey: string }) {
  commentsDrawerSubjectRefKey.value = payload.subjectRefKey;
  commentsDrawerVisible.value = true;
}

function handleCloseCommentsDrawer() {
  commentsDrawerVisible.value = false;
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:inline-comments"] });
}

function handleJumpToFrontDesk() {
  window.open("/moments", "_blank");
}

usePluginShikiScriptLoader();
</script>

<template>
  <VPageShell>
    <template #header>
      <VPageHeader title="瞬间">
        <template #icon>
          <MingcuteMomentsLine />
        </template>
        <template #actions>
          <VTag
            v-if="summary && summary.pendingCount > 0"
            color="warning"
            variant="soft"
            clickable
            rounded
            @click="handleSelectStatus(statusFilter === 'pending' ? 'all' : 'pending')"
          >
            {{ summary.pendingCount }} 条待审核
          </VTag>

          <div class=":uno: lg:hidden">
            <VButton size="sm" variant="outline" @click="insightsDrawerVisible = true">
              <template #icon>
                <LucideCalendar />
              </template>
              热力图与标签
            </VButton>
          </div>

          <VButton size="sm" variant="ghost" @click="handleJumpToFrontDesk">
            <template #icon>
              <IconExternalLinkLine />
            </template>
            跳转到前台
          </VButton>
        </template>
      </VPageHeader>
    </template>

    <div class=":uno: moments-content mx-auto max-w-[1200px] w-full">
      <div class=":uno: gap-4 grid grid-cols-1 items-start lg:grid-cols-[minmax(0,1fr)_18.5rem]">
        <!-- Main Column: Composer + Toolbar + Card Stream -->
        <div class=":uno: flex flex-col gap-3.5 min-w-0">
          <HasPermission :permissions="['plugin:moments:manage']">
            <MomentEdit ref="topComposerRef" @expand-drawer="handleOpenFocusCompose" />
          </HasPermission>

          <VCard flush overflow="visible">
            <div class=":uno: px-4 py-3">
              <VListToolbar
                :selectable="canManage"
                :selected-count="selectedNames.length"
                :item-count="moments?.length ?? 0"
                :batch-actions="batchActions"
                batch-actions-placement="action-bar"
                filter-panel-width="min(19rem, calc(100vw - 4.5rem))"
                :refreshing="isFetching"
                @select-all-change="handleSelectAllChange"
                @clear-selection="selectedNames = []"
                @clear-filters="resetAllFilters"
                @refresh="refreshAll"
              >
                <template #search>
                  <SearchInput v-model="keyword" placeholder="搜索瞬间…" />
                </template>
                <template #filters>
                  <VFilterBarItem
                    label="状态"
                    :active="statusFilter !== 'all'"
                    :summary="statusFilterSummary"
                    @clear="statusFilter = 'all'"
                  >
                    <VSegmentedControl
                      v-model="statusFilter"
                      :options="statusOptions"
                      size="sm"
                      aria-label="按状态筛选瞬间"
                    />
                    <template #panel="{ close }">
                      <div class=":uno: p-1.5 flex flex-col gap-0.5">
                        <button
                          v-for="option in statusOptions"
                          :key="option.value"
                          type="button"
                          class=":uno: text-control-sm px-2.5 py-2 rounded-base flex gap-2 w-full cursor-pointer transition-colors items-center justify-between"
                          :class="
                            statusFilter === option.value
                              ? ':uno: bg-primary-soft text-primary font-medium'
                              : ':uno: text-foreground hover:bg-surface-hover'
                          "
                          @click="
                            statusFilter = option.value;
                            close();
                          "
                        >
                          <span class=":uno: flex gap-2 items-center">
                            <LucideCheck
                              class=":uno: shrink-0 size-3.5"
                              :class="
                                statusFilter === option.value
                                  ? ':uno: opacity-100'
                                  : ':uno: opacity-0'
                              "
                            />
                            <span>{{ option.label }}</span>
                          </span>
                          <span
                            v-if="option.badge !== undefined"
                            class=":uno: text-control-xs text-foreground-muted tabular-nums"
                          >
                            {{ option.badge }}
                          </span>
                        </button>
                      </div>
                    </template>
                  </VFilterBarItem>
                  <VFilterBarItem
                    label="媒体"
                    :active="hasMediaOnly"
                    :summary="hasMediaOnly ? '含图/音视频' : undefined"
                    @clear="hasMediaOnly = false"
                  >
                    <VButton
                      v-tooltip="'仅看含图/音视频'"
                      size="sm"
                      :variant="hasMediaOnly ? 'soft' : 'ghost'"
                      :color="hasMediaOnly ? 'primary' : 'neutral'"
                      @click="handleToggleHasMedia"
                    >
                      <template #icon>
                        <IconImageAddLine />
                      </template>
                      <span>含媒体</span>
                    </VButton>
                    <template #panel="{ close }">
                      <div class=":uno: p-1.5 flex flex-col gap-0.5">
                        <button
                          type="button"
                          class=":uno: text-control-sm px-2.5 py-2 rounded-base flex gap-2 w-full cursor-pointer transition-colors items-center justify-between"
                          :class="
                            !hasMediaOnly
                              ? ':uno: bg-primary-soft text-primary font-medium'
                              : ':uno: text-foreground hover:bg-surface-hover'
                          "
                          @click="
                            hasMediaOnly = false;
                            close();
                          "
                        >
                          <span class=":uno: flex gap-2 items-center">
                            <LucideCheck
                              class=":uno: shrink-0 size-3.5"
                              :class="!hasMediaOnly ? ':uno: opacity-100' : ':uno: opacity-0'"
                            />
                            <span>全部内容</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          class=":uno: text-control-sm px-2.5 py-2 rounded-base flex gap-2 w-full cursor-pointer transition-colors items-center justify-between"
                          :class="
                            hasMediaOnly
                              ? ':uno: bg-primary-soft text-primary font-medium'
                              : ':uno: text-foreground hover:bg-surface-hover'
                          "
                          @click="
                            hasMediaOnly = true;
                            close();
                          "
                        >
                          <span class=":uno: flex gap-2 items-center">
                            <LucideCheck
                              class=":uno: shrink-0 size-3.5"
                              :class="hasMediaOnly ? ':uno: opacity-100' : ':uno: opacity-0'"
                            />
                            <span>仅含图/音视频</span>
                          </span>
                          <span class=":uno: text-control-xs text-foreground-muted tabular-nums">
                            {{ summary?.mediaCount ?? 0 }}
                          </span>
                        </button>
                      </div>
                    </template>
                  </VFilterBarItem>
                  <VFilterDateRangeDropdown
                    v-if="!isCompactViewport"
                    :model-value="effectiveDateRange"
                    label="日期"
                    locale="zh-CN"
                    :presets="datePresets"
                    @update:model-value="handleRangeChange"
                  />
                  <VFilterBarItem
                    v-else
                    label="日期"
                    :active="hasDateFilter"
                    :summary="dateRangeSummary"
                    @clear="handleRangeChange(undefined)"
                  >
                    <template #panel="{ close }">
                      <div class=":uno: flex flex-col">
                        <div
                          class=":uno: px-3 pb-2 pt-2.5 border-b border-border flex flex-wrap gap-1.5"
                        >
                          <VButton
                            v-for="preset in datePresets"
                            :key="preset.label"
                            size="xs"
                            variant="soft"
                            @click="handleCompactRangeChange(preset.value(), close)"
                          >
                            {{ preset.label }}
                          </VButton>
                        </div>
                        <div class=":uno: flex justify-center overflow-x-auto">
                          <VDateRangePickerPanel
                            :model-value="effectiveDateRange"
                            :number-of-months="1"
                            locale="zh-CN"
                            @update:model-value="handleCompactRangeChange($event, close)"
                          />
                        </div>
                      </div>
                    </template>
                  </VFilterBarItem>
                </template>
              </VListToolbar>
            </div>

            <div
              v-if="hasFilterChips || statusFilter !== 'all'"
              class=":uno: text-control-xs text-foreground-secondary px-4 py-2 border-t border-border rounded-b-[inherit] bg-surface-subtle flex flex-wrap gap-2 items-center"
              :class="!hasFilterChips ? ':uno: lg:hidden' : ''"
            >
              <span>当前筛选：</span>
              <span v-if="statusFilter !== 'all'" class=":uno: inline-flex lg:hidden">
                <VTag
                  color="primary"
                  variant="soft"
                  size="sm"
                  closable
                  @close="statusFilter = 'all'"
                >
                  状态：{{ statusFilterSummary }}
                </VTag>
              </span>
              <VTag
                v-if="tag"
                color="primary"
                variant="soft"
                size="sm"
                closable
                @close="tag = undefined"
              >
                标签：#{{ tag }}
              </VTag>
              <VTag
                v-if="selectedDate"
                color="primary"
                variant="soft"
                size="sm"
                closable
                @close="selectedDate = undefined"
              >
                日期：{{ selectedDate }}
              </VTag>
              <VTag
                v-else-if="momentsRangeTime?.start"
                color="primary"
                variant="soft"
                size="sm"
                closable
                @close="momentsRangeTime = undefined"
              >
                日期：{{ dateRangeSummary }}
              </VTag>
              <VTag
                v-if="hasMediaOnly"
                color="primary"
                variant="soft"
                size="sm"
                closable
                @close="hasMediaOnly = false"
              >
                仅含图/音视频
              </VTag>
              <VButton size="xs" variant="ghost" @click="resetAllFilters">清空全部</VButton>
            </div>
          </VCard>

          <VLoading v-if="isLoading" />

          <Transition v-else appear name="fade">
            <ul
              v-if="moments && moments.length > 0"
              class=":uno: m-0 p-0 list-none flex flex-col gap-3"
              role="list"
            >
              <li v-for="moment in moments" :key="moment.moment.metadata.name">
                <MomentItem
                  :listed-moment="moment"
                  :selectable="canManage"
                  :selected="selectedNames.includes(moment.moment.metadata.name)"
                  @toggle-select="handleToggleSelect"
                  @remove="refreshAll()"
                  @expand-edit-drawer="handleOpenFocusCompose"
                  @expand-comments-drawer="handleOpenCommentsDrawer"
                />
              </li>
            </ul>

            <VCard v-else>
              <VEmpty
                size="sm"
                :title="hasActiveFilters ? '没有符合筛选条件的瞬间' : '暂无瞬间'"
                :message="
                  hasActiveFilters
                    ? '可以尝试调整筛选条件或清空搜索关键词。'
                    : '在上方输入框写下第一条瞬间，支持富文本、#标签、图片与心情记录。'
                "
              >
                <template v-if="hasActiveFilters" #actions>
                  <VButton size="sm" @click="resetAllFilters">重置筛选</VButton>
                </template>
              </VEmpty>
            </VCard>
          </Transition>

          <div v-if="hasPrevious || hasNext" class=":uno: my-2 flex justify-center">
            <VPagination
              v-model:page="page"
              v-model:size="size"
              :total="total"
              :size-options="[20, 30, 50, 100]"
            />
          </div>
        </div>

        <!-- Right Sticky Insights Column (single-viewport, zero outer scroll) -->
        <aside
          class=":uno: hidden self-start top-4 sticky lg:flex lg:flex-col lg:max-h-[calc(100dvh-7.5rem)]"
          aria-label="记录节奏与标签导航"
        >
          <MomentInsightsSidebar
            v-model:rhythm-mode="rhythmMode"
            v-model:period-offset="rhythmPeriodOffset"
            v-model:selected-year="rhythmYear"
            :summary="summary"
            :loading="isSummaryLoading"
            :selected-tag="tag"
            :selected-date-range="activeHeatmapRange"
            @select-tag="handleSelectTag"
            @select-date-range="handleSelectHeatmapRange"
          />
        </aside>
      </div>
    </div>

    <!-- On-demand Focus Composer Drawer -->
    <VDrawer
      v-model:visible="focusComposeDrawerVisible"
      :title="
        focusComposeDraft?.moment.metadata.creationTimestamp ? '专注编辑瞬间' : '专注撰写瞬间'
      "
      description="快捷键 ⌘/Ctrl + Enter 保存"
      size="min(680px, 95vw)"
      @close="focusComposeDraft = undefined"
    >
      <div class=":uno: moments-content">
        <MomentEdit
          v-if="focusComposeDrawerVisible"
          :moment="
            focusComposeDraft?.moment.metadata.creationTimestamp
              ? focusComposeDraft.moment
              : undefined
          "
          :initial-draft="focusComposeDraft"
          in-drawer
          autofocus="end"
          @update="handleFocusComposeUpdated"
          @cancel="focusComposeDrawerVisible = false"
        />
      </div>
    </VDrawer>

    <!-- On-demand Full Comments Drawer -->
    <VDrawer
      v-model:visible="commentsDrawerVisible"
      title="评论管理"
      size="min(880px, 95vw)"
      @close="handleCloseCommentsDrawer"
    >
      <SubjectQueryCommentList
        v-if="commentsDrawerVisible && commentsDrawerSubjectRefKey"
        :subject-ref-key="commentsDrawerSubjectRefKey"
      />
    </VDrawer>

    <!-- Narrow-screen Insights Drawer -->
    <VDrawer
      v-model:visible="insightsDrawerVisible"
      title="热力图与标签导航"
      size="min(340px, 90vw)"
    >
      <MomentInsightsSidebar
        v-model:rhythm-mode="rhythmMode"
        v-model:period-offset="rhythmPeriodOffset"
        v-model:selected-year="rhythmYear"
        :summary="summary"
        :loading="isSummaryLoading"
        :selected-tag="tag"
        :selected-date-range="activeHeatmapRange"
        @select-tag="handleSelectTag"
        @select-date-range="handleSelectHeatmapRange"
      />
    </VDrawer>
  </VPageShell>
</template>
