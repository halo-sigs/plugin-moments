<script setup lang="ts">
import type { MomentSummary } from "@/api";
import { buildHeatmapWeeks, buildTagTree } from "@/utils/moment-insights";
import {
  IconClose,
  IconEyeOff,
  IconImageAddLine,
  VButton,
  VCard,
  VScrollArea,
} from "@halo-dev/components";
import { computed, ref } from "vue";
import LucideCalendar from "~icons/lucide/calendar";
import LucideCheckCircle2 from "~icons/lucide/check-circle-2";
import LucideSearch from "~icons/lucide/search";

const props = withDefaults(
  defineProps<{
    summary?: MomentSummary;
    loading?: boolean;
    selectedTag?: string;
    selectedDate?: string;
    hasMediaOnly?: boolean;
    statusFilter?: "all" | "public" | "private" | "pending";
    recent7DaysActive?: boolean;
    pendingLabel?: string;
  }>(),
  {
    summary: undefined,
    loading: false,
    selectedTag: undefined,
    selectedDate: undefined,
    hasMediaOnly: false,
    statusFilter: "all",
    recent7DaysActive: false,
    pendingLabel: "待审核",
  }
);

const emit = defineEmits<{
  (event: "select-tag", tag?: string): void;
  (event: "select-date", date?: string): void;
  (event: "toggle-has-media"): void;
  (event: "select-status", status: "all" | "public" | "private" | "pending"): void;
  (event: "toggle-recent-7-days"): void;
}>();

const tagKeyword = ref("");

const heatmapWeeks = computed(() => buildHeatmapWeeks(props.summary?.dailyCounts || {}, 12));
const tagTree = computed(() => buildTagTree(props.summary?.tags || [], tagKeyword.value));
const tagCount = computed(() => props.summary?.tags?.length ?? 0);

function handleClickDate(date: string) {
  emit("select-date", props.selectedDate === date ? undefined : date);
}

function handleClickTag(tag: string) {
  emit("select-tag", props.selectedTag === tag ? undefined : tag);
}

function handleToggleStatus(target: "pending" | "private") {
  emit("select-status", props.statusFilter === target ? "all" : target);
}
</script>

<template>
  <div class=":uno: flex flex-col gap-3">
    <!-- Overview stats + 12-week heatmap -->
    <VCard>
      <div class=":uno: mb-2.5 flex gap-2 items-center justify-between">
        <span class=":uno: text-control-sm text-foreground font-semibold">记录节奏</span>
        <VButton
          v-if="selectedDate"
          size="xs"
          variant="ghost"
          @click="emit('select-date', undefined)"
        >
          清除日期
        </VButton>
        <span v-else class=":uno: text-control-xs text-foreground-muted">近 12 周</span>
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

      <div class=":uno: moment-heatmap">
        <div
          class=":uno: text-[11px] text-foreground-muted leading-none mb-1.5 gap-1 grid grid-cols-12"
          aria-hidden="true"
        >
          <span
            v-for="(week, idx) in heatmapWeeks"
            :key="idx"
            class=":uno: whitespace-nowrap overflow-visible"
          >
            {{ week.monthLabel || "" }}
          </span>
        </div>

        <div class=":uno: gap-1 grid grid-cols-12" role="grid" aria-label="近 12 周瞬间活跃热力图">
          <div
            v-for="(week, weekIndex) in heatmapWeeks"
            :key="weekIndex"
            class=":uno: gap-1 grid grid-rows-7"
            role="row"
          >
            <button
              v-for="day in week.days"
              :key="day.date"
              v-tooltip="`${day.date} · ${day.count} 条瞬间`"
              type="button"
              class=":uno: moment-heatmap__cell p-0 border border-transparent rounded-[3px] aspect-square cursor-pointer transition-transform hover:scale-110"
              :class="{
                ':uno: moment-heatmap__cell--today': day.isToday,
                ':uno: moment-heatmap__cell--selected': selectedDate === day.date,
              }"
              :data-level="day.level"
              :aria-label="`${day.date}，${day.count} 条瞬间`"
              :aria-pressed="selectedDate === day.date"
              @click="handleClickDate(day.date)"
            />
          </div>
        </div>

        <div class=":uno: text-[11px] text-foreground-muted mt-2 flex items-center justify-end">
          <div class=":uno: inline-flex gap-1 items-center">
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
    </VCard>

    <!-- Multi-level tags with independent scroll -->
    <VCard>
      <div class=":uno: mb-2.5 flex gap-2 items-center justify-between">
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

      <div
        class=":uno: mb-2 px-2.5 border border-input rounded-base bg-surface-subtle flex gap-1.5 h-control-sm transition-all items-center focus-within:border-ring focus-within:bg-surface focus-within:ring-2 focus-within:ring-ring/20"
      >
        <LucideSearch class=":uno: text-foreground-muted shrink-0 size-3.5" aria-hidden="true" />
        <input
          v-model="tagKeyword"
          type="text"
          placeholder="搜索标签…"
          class=":uno: text-control-xs text-foreground border-none bg-transparent w-full placeholder:text-foreground-muted focus:outline-hidden"
        />
        <button
          v-if="tagKeyword"
          type="button"
          class=":uno: text-foreground-muted p-0 border-none bg-transparent flex cursor-pointer items-center justify-center hover:text-foreground"
          aria-label="清空标签搜索"
          @click="tagKeyword = ''"
        >
          <IconClose class=":uno: size-3.5" />
        </button>
      </div>

      <div
        v-if="!loading && tagTree.length === 0"
        class=":uno: text-control-xs text-foreground-muted py-4 text-center"
      >
        {{ tagKeyword ? "没有匹配的标签" : "暂无标签，写作时输入 #标签 即可创建" }}
      </div>

      <VScrollArea v-else overscroll-contain viewport-class=":uno: max-h-56 pr-1">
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

    <!-- Quick filters -->
    <VCard>
      <div class=":uno: text-control-sm text-foreground font-semibold mb-2.5">快捷筛选</div>
      <div class=":uno: flex flex-wrap gap-1.5">
        <VButton
          size="xs"
          :variant="hasMediaOnly ? 'soft' : 'outline'"
          :color="hasMediaOnly ? 'primary' : 'neutral'"
          @click="emit('toggle-has-media')"
        >
          <template #icon>
            <IconImageAddLine />
          </template>
          含图/音视频（{{ summary?.mediaCount ?? 0 }}）
        </VButton>
        <VButton
          size="xs"
          :variant="statusFilter === 'pending' ? 'soft' : 'outline'"
          :color="statusFilter === 'pending' ? 'primary' : 'neutral'"
          @click="handleToggleStatus('pending')"
        >
          <template #icon>
            <LucideCheckCircle2 />
          </template>
          {{ pendingLabel }}（{{ summary?.pendingCount ?? 0 }}）
        </VButton>
        <VButton
          size="xs"
          :variant="statusFilter === 'private' ? 'soft' : 'outline'"
          :color="statusFilter === 'private' ? 'primary' : 'neutral'"
          @click="handleToggleStatus('private')"
        >
          <template #icon>
            <IconEyeOff />
          </template>
          仅私有（{{ summary?.privateCount ?? 0 }}）
        </VButton>
        <VButton
          size="xs"
          :variant="recent7DaysActive ? 'soft' : 'outline'"
          :color="recent7DaysActive ? 'primary' : 'neutral'"
          @click="emit('toggle-recent-7-days')"
        >
          <template #icon>
            <LucideCalendar />
          </template>
          最近 7 天
        </VButton>
      </div>
    </VCard>
  </div>
</template>
