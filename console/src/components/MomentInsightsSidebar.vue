<script setup lang="ts">
import type { MomentSummary } from "@/api";
import {
  buildHeatmapRows,
  buildTagTree,
  buildYearlyMonthStats,
  formatLocalDateKey,
  resolveMonthRangeDates,
  resolvePeriodEndDate,
} from "@/utils/moment-insights";
import { VButton, VCard, VScrollArea } from "@halo-dev/components";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import LucideChevronLeft from "~icons/lucide/chevron-left";
import LucideChevronRight from "~icons/lucide/chevron-right";

export interface HeatmapDateRange {
  start: string;
  end: string;
}

const props = withDefaults(
  defineProps<{
    summary?: MomentSummary;
    loading?: boolean;
    selectedTag?: string;
    selectedDateRange?: HeatmapDateRange;
    rhythmMode?: "daily" | "yearly";
    periodOffset?: number;
    selectedYear?: number;
  }>(),
  {
    summary: undefined,
    loading: false,
    selectedTag: undefined,
    selectedDateRange: undefined,
    rhythmMode: "daily",
    periodOffset: 0,
    selectedYear: () => new Date().getFullYear(),
  }
);

const emit = defineEmits<{
  (event: "select-tag", tag?: string): void;
  (event: "select-date-range", range?: HeatmapDateRange): void;
  (event: "update:rhythmMode", mode: "daily" | "yearly"): void;
  (event: "update:periodOffset", offset: number): void;
  (event: "update:selectedYear", year: number): void;
}>();

const currentYear = new Date().getFullYear();
const tagKeyword = ref("");

// Interactive range picking state for daily heatmap (click-twice or click-and-drag)
const pendingStartDate = ref<string | null>(null);
const hoverDate = ref<string | null>(null);
const isDragging = ref(false);

// Interactive month range picking state for yearly view (click-twice or click-and-drag)
const pendingStartMonth = ref<number | null>(null);
const hoverMonth = ref<number | null>(null);
const isDraggingMonth = ref(false);
const selectedMonthSpan = ref<{ year: number; start: number; end: number } | null>(null);

const today = computed(() => new Date());
const windowEndDate = computed(() => resolvePeriodEndDate(12, props.periodOffset, today.value));

const heatmapRows = computed(() =>
  buildHeatmapRows(props.summary?.dailyCounts || {}, 84, 12, windowEndDate.value, today.value)
);

const windowRangeLabel = computed(() => {
  const firstRow = heatmapRows.value[0];
  const lastRow = heatmapRows.value[heatmapRows.value.length - 1];
  const start = firstRow?.days[0]?.date;
  const end = lastRow?.days[lastRow.days.length - 1]?.date;
  if (!start || !end) {
    return "";
  }
  return `${start} ~ ${end}`;
});

const yearlyMonths = computed(() =>
  buildYearlyMonthStats(props.selectedYear, props.summary?.dailyCounts || {})
);

const tagTree = computed(() => buildTagTree(props.summary?.tags || [], tagKeyword.value));
const tagCount = computed(() => props.summary?.tags?.length ?? 0);

const previewRange = computed<HeatmapDateRange | null>(() => {
  if (!pendingStartDate.value || !hoverDate.value) {
    return null;
  }
  const a = pendingStartDate.value;
  const b = hoverDate.value;
  return a <= b ? { start: a, end: b } : { start: b, end: a };
});

const previewMonthSpan = computed<{ start: number; end: number } | null>(() => {
  if (pendingStartMonth.value === null || hoverMonth.value === null) {
    return null;
  }
  return {
    start: Math.min(pendingStartMonth.value, hoverMonth.value),
    end: Math.max(pendingStartMonth.value, hoverMonth.value),
  };
});

const selectedRangeDisplay = computed(() => {
  if (props.rhythmMode === "yearly" && selectedMonthSpan.value) {
    const { year, start, end } = selectedMonthSpan.value;
    if (start === end) {
      return `${year}年${start}月`;
    }
    return `${year}年${start}月 ~ ${end}月`;
  }
  if (!props.selectedDateRange) {
    return "";
  }
  const { start, end } = props.selectedDateRange;
  return start === end ? start : `${start} ~ ${end}`;
});

watch(
  () => props.selectedDateRange,
  (nextRange) => {
    if (!nextRange) {
      pendingStartDate.value = null;
      hoverDate.value = null;
      pendingStartMonth.value = null;
      hoverMonth.value = null;
      isDraggingMonth.value = false;
      selectedMonthSpan.value = null;
      return;
    }

    const span = selectedMonthSpan.value;
    if (span) {
      const expected = resolveMonthRangeDates(span.year, span.start, span.end);
      const matchesSpan = expected.start === nextRange.start && expected.end === nextRange.end;
      if (!matchesSpan) {
        pendingStartMonth.value = null;
        hoverMonth.value = null;
        isDraggingMonth.value = false;
        selectedMonthSpan.value = null;
      }
    }
  }
);

function normalizeRange(a: string, b: string): HeatmapDateRange {
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

function handleCellMouseDown(date: string) {
  if (pendingStartDate.value) {
    if (pendingStartDate.value === date) {
      pendingStartDate.value = null;
      hoverDate.value = null;
      emit("select-date-range", undefined);
      return;
    }
    const range = normalizeRange(pendingStartDate.value, date);
    pendingStartDate.value = null;
    hoverDate.value = null;
    isDragging.value = false;
    emit("select-date-range", range);
    return;
  }

  pendingStartDate.value = date;
  hoverDate.value = date;
  isDragging.value = true;
  emit("select-date-range", { start: date, end: date });
}

function handleCellMouseEnter(date: string) {
  if (isDragging.value || pendingStartDate.value) {
    hoverDate.value = date;
  }
}

function handleDailyGridMouseLeave() {
  if (!isDragging.value) {
    hoverDate.value = null;
  }
}

function handleCellKeyActivate(date: string) {
  handleCellMouseDown(date);
  isDragging.value = false;
}

function handleGlobalMouseUp() {
  if (isDragging.value) {
    isDragging.value = false;
    if (pendingStartDate.value && hoverDate.value && hoverDate.value !== pendingStartDate.value) {
      const range = normalizeRange(pendingStartDate.value, hoverDate.value);
      pendingStartDate.value = null;
      hoverDate.value = null;
      emit("select-date-range", range);
    }
  }

  if (isDraggingMonth.value) {
    isDraggingMonth.value = false;
    const hasMonthDragRange =
      pendingStartMonth.value !== null &&
      hoverMonth.value !== null &&
      hoverMonth.value !== pendingStartMonth.value;
    if (hasMonthDragRange && pendingStartMonth.value !== null && hoverMonth.value !== null) {
      const start = Math.min(pendingStartMonth.value, hoverMonth.value);
      const end = Math.max(pendingStartMonth.value, hoverMonth.value);
      pendingStartMonth.value = null;
      hoverMonth.value = null;
      selectedMonthSpan.value = { year: props.selectedYear, start, end };
      emit("select-date-range", resolveMonthRangeDates(props.selectedYear, start, end));
    }
  }
}

onMounted(() => {
  window.addEventListener("mouseup", handleGlobalMouseUp);
});

onBeforeUnmount(() => {
  window.removeEventListener("mouseup", handleGlobalMouseUp);
});

function isDateInActiveRange(date: string): boolean {
  const active = props.selectedDateRange;
  if (!active) {
    return false;
  }
  return date >= active.start && date <= active.end;
}

function isDateEdge(date: string): boolean {
  if (pendingStartDate.value === date) {
    return true;
  }
  const activeSpan = previewRange.value || props.selectedDateRange;
  if (!activeSpan) {
    return false;
  }
  return date === activeSpan.start || date === activeSpan.end;
}

function isDateInPreview(date: string): boolean {
  if (!previewRange.value) {
    return false;
  }
  return date >= previewRange.value.start && date <= previewRange.value.end;
}

function handleMonthMouseDown(month: number) {
  if (pendingStartMonth.value !== null) {
    if (pendingStartMonth.value === month) {
      pendingStartMonth.value = null;
      hoverMonth.value = null;
      isDraggingMonth.value = false;
      selectedMonthSpan.value = null;
      emit("select-date-range", undefined);
      return;
    }
    const start = Math.min(pendingStartMonth.value, month);
    const end = Math.max(pendingStartMonth.value, month);
    pendingStartMonth.value = null;
    hoverMonth.value = null;
    isDraggingMonth.value = false;
    selectedMonthSpan.value = { year: props.selectedYear, start, end };
    emit("select-date-range", resolveMonthRangeDates(props.selectedYear, start, end));
    return;
  }

  pendingStartMonth.value = month;
  hoverMonth.value = month;
  isDraggingMonth.value = true;
  selectedMonthSpan.value = { year: props.selectedYear, start: month, end: month };
  emit("select-date-range", resolveMonthRangeDates(props.selectedYear, month, month));
}

function handleMonthMouseEnter(month: number) {
  if (isDraggingMonth.value || pendingStartMonth.value !== null) {
    hoverMonth.value = month;
  }
}

function handleYearlyGridMouseLeave() {
  if (!isDraggingMonth.value) {
    hoverMonth.value = null;
  }
}

function handleMonthKeyActivate(month: number) {
  handleMonthMouseDown(month);
  isDraggingMonth.value = false;
}

function resolveActiveMonthSpan(): { start: number; end: number } | null {
  const span = selectedMonthSpan.value;
  if (span && span.year === props.selectedYear) {
    return { start: span.start, end: span.end };
  }
  const active = props.selectedDateRange;
  if (!active) {
    return null;
  }
  let start: number | null = null;
  let end: number | null = null;
  for (let month = 1; month <= 12; month += 1) {
    const range = resolveMonthRangeDates(props.selectedYear, month, month);
    if (active.start <= range.end && active.end >= range.start) {
      if (start === null) {
        start = month;
      }
      end = month;
    }
  }
  if (start === null || end === null) {
    return null;
  }
  return { start, end };
}

function isMonthInActiveRange(month: number): boolean {
  const span = resolveActiveMonthSpan();
  if (!span) {
    return false;
  }
  return month >= span.start && month <= span.end;
}

function isMonthInPreview(month: number): boolean {
  if (!previewMonthSpan.value) {
    return false;
  }
  return month >= previewMonthSpan.value.start && month <= previewMonthSpan.value.end;
}

function isMonthEdge(month: number): boolean {
  if (pendingStartMonth.value === month) {
    return true;
  }
  const activeSpan = previewMonthSpan.value || resolveActiveMonthSpan();
  if (!activeSpan) {
    return false;
  }
  return month === activeSpan.start || month === activeSpan.end;
}

function handleSwitchRhythmMode(mode: "daily" | "yearly") {
  if (props.rhythmMode === mode) {
    return;
  }
  pendingStartDate.value = null;
  hoverDate.value = null;
  pendingStartMonth.value = null;
  hoverMonth.value = null;
  isDraggingMonth.value = false;
  emit("update:rhythmMode", mode);
}

function handleStepPeriod(delta: number) {
  const next = Math.min(0, props.periodOffset + delta);
  if (next === props.periodOffset) {
    return;
  }
  hoverDate.value = null;
  isDragging.value = false;
  emit("update:periodOffset", next);
}

function handleStepYear(delta: number) {
  const next = Math.min(currentYear, props.selectedYear + delta);
  if (next === props.selectedYear) {
    return;
  }
  pendingStartMonth.value = null;
  hoverMonth.value = null;
  isDraggingMonth.value = false;
  selectedMonthSpan.value = null;
  emit("update:selectedYear", next);
}

function handleClearDateRange() {
  pendingStartDate.value = null;
  hoverDate.value = null;
  pendingStartMonth.value = null;
  hoverMonth.value = null;
  isDraggingMonth.value = false;
  selectedMonthSpan.value = null;
  emit("select-date-range", undefined);
}

function handleClickTag(tag: string) {
  emit("select-tag", props.selectedTag === tag ? undefined : tag);
}

const todayDateKey = computed(() => formatLocalDateKey(today.value));
</script>

<template>
  <div class=":uno: flex flex-col gap-3 max-h-full min-h-0">
    <!-- Overview stats + Daily (12-week stepper) / Yearly (12-month cards) rhythm -->
    <VCard class=":uno: shrink-0">
      <div class=":uno: mb-2.5 flex gap-2 items-center justify-between">
        <span class=":uno: text-control-sm text-foreground font-semibold">记录节奏</span>
        <div
          class=":uno: p-0.5 rounded-base bg-surface-muted inline-flex gap-0.5 items-center"
          role="tablist"
          aria-label="记录节奏视图切换"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="rhythmMode === 'daily'"
            class=":uno: text-[11px] px-2 py-0.5 rounded-sm border-none cursor-pointer transition-all"
            :class="
              rhythmMode === 'daily'
                ? ':uno: bg-surface text-foreground font-semibold shadow-xs'
                : ':uno: bg-transparent text-foreground-muted hover:text-foreground'
            "
            @click="handleSwitchRhythmMode('daily')"
          >
            按日
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="rhythmMode === 'yearly'"
            class=":uno: text-[11px] px-2 py-0.5 rounded-sm border-none cursor-pointer transition-all"
            :class="
              rhythmMode === 'yearly'
                ? ':uno: bg-surface text-foreground font-semibold shadow-xs'
                : ':uno: bg-transparent text-foreground-muted hover:text-foreground'
            "
            @click="handleSwitchRhythmMode('yearly')"
          >
            按年
          </button>
        </div>
      </div>

      <div class=":uno: mb-3 gap-2 grid grid-cols-3">
        <div class=":uno: px-2 py-2 text-center rounded-base bg-surface-subtle">
          <div class=":uno: text-base text-foreground leading-tight font-bold tabular-nums">
            {{ summary?.total ?? 0 }}
          </div>
          <div class=":uno: text-[11px] text-foreground-muted mt-0.5">总瞬间</div>
        </div>
        <div class=":uno: px-2 py-2 text-center rounded-base bg-surface-subtle">
          <div class=":uno: text-base text-foreground leading-tight font-bold tabular-nums">
            {{ tagCount }}
          </div>
          <div class=":uno: text-[11px] text-foreground-muted mt-0.5">标签数</div>
        </div>
        <div class=":uno: px-2 py-2 text-center rounded-base bg-surface-subtle">
          <div class=":uno: text-base text-foreground leading-tight font-bold tabular-nums">
            {{ summary?.activeDays ?? 0 }}
          </div>
          <div class=":uno: text-[11px] text-foreground-muted mt-0.5">活跃天数</div>
        </div>
      </div>

      <!-- Daily 12-week heatmap with historical stepping + range drag/two-click -->
      <div v-if="rhythmMode === 'daily'" class=":uno: moment-heatmap">
        <div class=":uno: mb-2 flex gap-1.5 items-center justify-between">
          <span class=":uno: text-[11px] text-foreground-muted truncate tabular-nums">
            {{ windowRangeLabel }}
          </span>
          <div class=":uno: flex shrink-0 gap-1 items-center">
            <button
              v-if="periodOffset < 0"
              type="button"
              class=":uno: text-[11px] text-primary-strong px-1 py-0.5 border-none bg-transparent cursor-pointer hover:underline"
              @click="emit('update:periodOffset', 0)"
            >
              回今天
            </button>
            <div
              class=":uno: p-0.5 border border-border rounded-sm bg-surface-subtle inline-flex items-center"
            >
              <button
                type="button"
                class=":uno: text-foreground-secondary rounded-xs border-none bg-transparent flex size-5 cursor-pointer transition-colors items-center justify-center hover:text-foreground hover:bg-surface-hover"
                aria-label="上一周期（更早 12 周）"
                @click="handleStepPeriod(-1)"
              >
                <LucideChevronLeft class=":uno: size-3.5" />
              </button>
              <button
                type="button"
                class=":uno: text-foreground-secondary rounded-xs border-none bg-transparent flex size-5 cursor-pointer transition-colors items-center justify-center hover:text-foreground hover:bg-surface-hover disabled:opacity-35 disabled:cursor-not-allowed"
                :disabled="periodOffset >= 0"
                aria-label="下一周期（更近 12 周）"
                @click="handleStepPeriod(1)"
              >
                <LucideChevronRight class=":uno: size-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div
          class=":uno: p-[2px] flex flex-col gap-1 select-none -m-[2px]"
          role="grid"
          aria-label="瞬间活跃热力图"
          @mouseleave="handleDailyGridMouseLeave"
        >
          <div
            v-for="(row, rowIndex) in heatmapRows"
            :key="rowIndex"
            class=":uno: gap-1.5 grid grid-cols-[1.5rem_minmax(0,1fr)] items-center"
            role="row"
          >
            <span
              class=":uno: text-[10.5px] text-foreground-muted leading-none text-right select-none whitespace-nowrap tabular-nums"
              aria-hidden="true"
            >
              {{ row.monthLabel || "" }}
            </span>
            <div class=":uno: gap-1 grid grid-cols-12">
              <button
                v-for="day in row.days"
                :key="day.date"
                v-tooltip="`${day.date} · ${day.count} 条瞬间`"
                type="button"
                class=":uno: moment-heatmap__cell p-0 border border-transparent rounded-[3.5px] aspect-square cursor-pointer transition-all hover:scale-110"
                :class="{
                  ':uno: moment-heatmap__cell--today': day.isToday || day.date === todayDateKey,
                  ':uno: moment-heatmap__cell--in-range': isDateInActiveRange(day.date),
                  ':uno: moment-heatmap__cell--preview': isDateInPreview(day.date),
                  ':uno: moment-heatmap__cell--selected': isDateEdge(day.date),
                }"
                :data-level="day.level"
                :aria-label="`${day.date}，${day.count} 条瞬间`"
                :aria-pressed="isDateInActiveRange(day.date)"
                @mousedown.prevent="handleCellMouseDown(day.date)"
                @mouseenter="handleCellMouseEnter(day.date)"
                @keydown.enter.prevent="handleCellKeyActivate(day.date)"
                @keydown.space.prevent="handleCellKeyActivate(day.date)"
              />
            </div>
          </div>
        </div>

        <div class=":uno: text-[11px] text-foreground-muted mt-2 flex items-center justify-between">
          <span class=":uno: truncate">
            {{ pendingStartDate ? "再点终点或拖选区间" : "点选单日或拖选区间" }}
          </span>
          <div class=":uno: inline-flex shrink-0 gap-1 items-center">
            <span>少</span>
            <span class=":uno: moment-heatmap__swatch" data-level="0" />
            <span class=":uno: moment-heatmap__swatch" data-level="1" />
            <span class=":uno: moment-heatmap__swatch" data-level="2" />
            <span class=":uno: moment-heatmap__swatch" data-level="3" />
            <span class=":uno: moment-heatmap__swatch" data-level="4" />
            <span>多</span>
          </div>
        </div>
      </div>

      <!-- Yearly 12-month activity tiles with single-month / multi-month range selection -->
      <div v-else class=":uno: moment-yearly">
        <div class=":uno: mb-2 flex gap-2 items-center justify-between">
          <div
            class=":uno: p-0.5 border border-border rounded-sm bg-surface-subtle inline-flex gap-0.5 items-center"
          >
            <button
              type="button"
              class=":uno: text-foreground-secondary rounded-xs border-none bg-transparent flex size-5 cursor-pointer transition-colors items-center justify-center hover:text-foreground hover:bg-surface-hover"
              aria-label="上一年"
              @click="handleStepYear(-1)"
            >
              <LucideChevronLeft class=":uno: size-3.5" />
            </button>
            <span class=":uno: text-control-xs text-foreground font-medium px-1.5 tabular-nums">
              {{ selectedYear }} 年
            </span>
            <button
              type="button"
              class=":uno: text-foreground-secondary rounded-xs border-none bg-transparent flex size-5 cursor-pointer transition-colors items-center justify-center hover:text-foreground hover:bg-surface-hover disabled:opacity-35 disabled:cursor-not-allowed"
              :disabled="selectedYear >= currentYear"
              aria-label="下一年"
              @click="handleStepYear(1)"
            >
              <LucideChevronRight class=":uno: size-3.5" />
            </button>
          </div>
          <span class=":uno: text-[11px] text-foreground-muted">
            {{ pendingStartMonth !== null ? "移动预览，再点或松手确认" : "点单月或拖选跨月" }}
          </span>
        </div>

        <div
          class=":uno: gap-1.5 grid grid-cols-4 select-none"
          @mouseleave="handleYearlyGridMouseLeave"
        >
          <button
            v-for="item in yearlyMonths"
            :key="item.month"
            type="button"
            class=":uno: moment-yearly__tile px-1.5 py-1.5 text-left border border-border rounded-base bg-surface-subtle cursor-pointer transition-all hover:border-border-strong"
            :class="{
              ':uno: moment-yearly__tile--in-range': isMonthInActiveRange(item.month),
              ':uno: moment-yearly__tile--preview': isMonthInPreview(item.month),
              ':uno: moment-yearly__tile--selected': isMonthEdge(item.month),
            }"
            :aria-pressed="isMonthInActiveRange(item.month)"
            @mousedown.prevent="handleMonthMouseDown(item.month)"
            @mouseenter="handleMonthMouseEnter(item.month)"
            @keydown.enter.prevent="handleMonthKeyActivate(item.month)"
            @keydown.space.prevent="handleMonthKeyActivate(item.month)"
          >
            <div class=":uno: flex gap-1 items-center justify-between">
              <span class=":uno: text-[11.5px] text-foreground font-semibold">
                {{ item.month }}月
              </span>
              <span class=":uno: text-[10.5px] text-foreground-muted tabular-nums">
                {{ item.count }}
              </span>
            </div>
            <div class=":uno: mt-1.5 rounded-full bg-surface-muted h-1 overflow-hidden">
              <div
                class=":uno: rounded-full bg-primary h-full transition-all"
                :style="{ width: `${Math.round(item.ratio * 100)}%` }"
              />
            </div>
          </button>
        </div>
      </div>

      <div
        v-if="selectedRangeDisplay"
        class=":uno: text-[11.5px] text-primary-strong mt-2.5 px-2.5 py-1.5 rounded-base bg-primary-soft flex gap-2 items-center justify-between"
      >
        <span class=":uno: truncate tabular-nums">{{ selectedRangeDisplay }}</span>
        <button
          type="button"
          class=":uno: text-[11px] text-primary-strong p-0 border-none bg-transparent shrink-0 cursor-pointer hover:underline"
          @click="handleClearDateRange"
        >
          清空
        </button>
      </div>
    </VCard>

    <!-- Multi-level tags filling remaining viewport height (only internal scroll, zero double scroll) -->
    <VCard full-height class=":uno: flex-1 min-h-0" body-class=":uno: flex flex-col min-h-0">
      <div class=":uno: mb-2.5 flex shrink-0 gap-2 items-center justify-between">
        <span class=":uno: text-control-sm text-foreground font-semibold">标签导航</span>
        <VButton
          v-if="selectedTag"
          size="xs"
          variant="ghost"
          @click="emit('select-tag', undefined)"
        >
          重置
        </VButton>
        <span v-else class=":uno: text-control-xs text-foreground-muted tabular-nums">
          共 {{ tagCount }} 个
        </span>
      </div>

      <div class=":uno: moment-tag-search mb-2.5 shrink-0">
        <SearchInput v-model="tagKeyword" sync placeholder="搜索标签…" />
      </div>

      <div
        v-if="!loading && tagTree.length === 0"
        class=":uno: text-control-xs text-foreground-muted py-4 text-center"
      >
        {{ tagKeyword ? "没有匹配的标签" : "暂无标签，写作时输入 #标签 即可创建" }}
      </div>

      <VScrollArea
        v-else
        overscroll-contain
        class=":uno: flex-1 min-h-0"
        viewport-class=":uno: max-h-56 pr-1 lg:max-h-full"
      >
        <div class=":uno: flex flex-col gap-0.5">
          <template v-for="node in tagTree" :key="node.name">
            <button
              type="button"
              class=":uno: text-control-xs px-2 text-left rounded-base border-none bg-transparent flex gap-2 h-control-sm w-full cursor-pointer transition-colors items-center justify-between"
              :class="
                selectedTag === node.name
                  ? ':uno: bg-primary-soft text-primary-strong font-semibold'
                  : ':uno: text-foreground-secondary hover:bg-surface-hover hover:text-foreground'
              "
              @click="handleClickTag(node.name)"
            >
              <span class=":uno: truncate"># {{ node.name }}</span>
              <span class=":uno: text-[11px] text-foreground-muted shrink-0 tabular-nums">
                {{ node.count }}
              </span>
            </button>

            <button
              v-for="child in node.children"
              :key="child.fullName"
              type="button"
              class=":uno: text-control-xs pl-5 pr-2 text-left rounded-base border-none bg-transparent flex gap-2 h-control-xs w-full cursor-pointer transition-colors items-center justify-between"
              :class="
                selectedTag === child.fullName
                  ? ':uno: bg-primary-soft text-primary-strong font-semibold'
                  : ':uno: text-foreground-muted hover:bg-surface-hover hover:text-foreground'
              "
              @click="handleClickTag(child.fullName)"
            >
              <span class=":uno: truncate">└ {{ child.label }}</span>
              <span class=":uno: text-[11px] text-foreground-subtle shrink-0 tabular-nums">
                {{ child.count }}
              </span>
            </button>
          </template>
        </div>
      </VScrollArea>
    </VCard>
  </div>
</template>
