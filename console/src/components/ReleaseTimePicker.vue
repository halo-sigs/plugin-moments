<script setup lang="ts">
import { Toast, VButton, VDatePickerDropdown } from "@halo-dev/components";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import LucideClock from "~icons/lucide/clock";

const model = defineModel<Date | null>({ required: true });

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatDate(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDateTime(date: Date) {
  return `${formatDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseLocalDateTime(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return undefined;
  }

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    0,
    0
  );

  return Number.isNaN(date.getTime()) ? undefined : date;
}

const open = ref(false);
const today = ref(formatDate(new Date()));
let timer: ReturnType<typeof setInterval> | undefined;

function updateToday() {
  today.value = formatDate(new Date());
}

function stopTimer() {
  if (timer !== undefined) {
    clearInterval(timer);
    timer = undefined;
  }
}

function syncTimer(value: boolean) {
  stopTimer();
  updateToday();
  if (value) {
    timer = setInterval(updateToday, 1000);
  }
}

watch(open, syncTimer);
onBeforeUnmount(stopTimer);

const isDateDisabled = (date: string) => date > today.value;

const pickerValue = computed<string | undefined>({
  get() {
    return formatDateTime(model.value ?? new Date());
  },
  set(value) {
    if (!value) {
      model.value = new Date();
      return;
    }

    const date = parseLocalDateTime(value);
    if (!date) {
      return;
    }

    if (date.getTime() > Date.now()) {
      Toast.warning("发布时间不能晚于当前时间");
      return;
    }

    model.value = date;
  },
});

const label = computed(() => {
  if (!model.value) {
    return "发布时间，默认为当前时间";
  }
  return `${formatDate(model.value)} ${pad(model.value.getHours())}:${pad(model.value.getMinutes())}`;
});
</script>

<template>
  <VDatePickerDropdown
    v-model:open="open"
    mode="datetime"
    locale="zh-CN"
    :hour-cycle="24"
    :model-value="pickerValue"
    :max-value="today"
    :is-date-disabled="isDateDisabled"
    panel-label="选择发布时间"
    calendar-label="发布时间"
    time-label="发布时间"
    clear-label="恢复当前时间"
    confirm-label="确定"
    @update:model-value="pickerValue = $event"
  >
    <template #trigger>
      <VButton
        :label="label"
        :variant="model ? 'soft' : 'ghost'"
        :color="model ? 'primary' : 'neutral'"
        size="sm"
        shape="round"
      >
        <template #icon>
          <LucideClock />
        </template>
        <template #default>
          <span v-if="model" class=":uno: tabular-nums">{{ label }}</span>
          <span v-else class=":uno: hidden sm:inline-block">发布时间</span>
        </template>
      </VButton>
    </template>
  </VDatePickerDropdown>
</template>
