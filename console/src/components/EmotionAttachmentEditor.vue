<script setup lang="ts">
import type { MomentEmotion } from "@/api/generated";
import {
  fetchLocation,
  fetchWeather,
  getCurrentPosition,
  moods,
  normalizeEmotion,
} from "@/utils/emotional-attachment";
import { VButton, VPopover } from "@halo-dev/components";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import Heart from "~icons/lucide/heart";
import LocateFixed from "~icons/lucide/locate-fixed";
import X from "~icons/lucide/x";

const model = defineModel<MomentEmotion>();
const expanded = ref(false);
const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ (event: "update:loading", value: boolean): void }>();
const loading = ref(false);
const message = ref("");
let requestId = 0;
let controller: AbortController | undefined;
const active = computed(() => expanded.value || !!normalizeEmotion(model.value));

function cancelLookup() {
  requestId++;
  controller?.abort();
  loading.value = false;
  emit("update:loading", false);
}

watch(model, (value) => {
  if (!value) {
    cancelLookup();
    message.value = "";
    expanded.value = false;
  }
});
onBeforeUnmount(cancelLookup);

function updateField(field: "mood" | "location" | "weather", value: string) {
  const next = { ...model.value, [field]: value };
  // A manual weather edit is no longer an unmodified provider reading.
  if (field === "weather") {
    delete next.weatherSource;
  }
  model.value = next;
}

function clear() {
  cancelLookup();
  model.value = undefined;
  message.value = "";
  expanded.value = false;
}

async function locate() {
  if (loading.value || props.disabled) return;
  const currentRequest = ++requestId;
  const requestController = new AbortController();
  controller = requestController;
  const { signal } = requestController;
  loading.value = true;
  emit("update:loading", true);
  message.value = "";
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const { coords } = await getCurrentPosition();
    if (currentRequest !== requestId) return;
    timeout = setTimeout(() => requestController.abort(), 10000);
    const [location, weather] = await Promise.allSettled([
      fetchLocation(coords, signal),
      fetchWeather(coords, signal),
    ]);
    if (currentRequest !== requestId) return;
    const next = { ...model.value };
    const failures: string[] = [];
    if (location.status === "fulfilled") {
      next.location = location.value;
    } else {
      failures.push("位置");
    }
    if (weather.status === "fulfilled") {
      next.weather = weather.value;
      next.weatherSource = "open-meteo";
    } else {
      failures.push("天气");
    }
    // Do not replace the form when both services failed.
    if (failures.length < 2) model.value = normalizeEmotion(next);
    message.value = failures.length
      ? `${failures.join("和")}获取失败，原有内容已保留，可重试或手动填写`
      : "已获取此刻的位置和天气";
  } catch (error) {
    if (currentRequest === requestId) {
      message.value = error instanceof Error ? error.message : "获取失败，请重试或手动填写";
    }
  } finally {
    clearTimeout(timeout);
    if (currentRequest === requestId) {
      loading.value = false;
      emit("update:loading", false);
    }
  }
}
</script>

<template>
  <VPopover
    v-model:open="expanded"
    placement="top-start"
    :offset="8"
    :arrow="false"
    :disabled="disabled"
    @open-auto-focus.prevent
    content-class=":uno: flex max-h-[var(--reka-popover-content-available-height)] flex-col overflow-hidden"
  >
    <VButton
      size="sm"
      :variant="active ? 'soft' : 'ghost'"
      :color="active ? 'primary' : 'neutral'"
      shape="circle"
      label="心情与天气"
      :disabled="disabled"
      :loading="loading"
    >
      <template #icon>
        <Heart aria-hidden="true" />
      </template>
    </VButton>
    <template #content="{ close }">
      <div
        class=":uno: flex min-h-0 w-[min(378px,calc(100vw-3rem))] flex-1 flex-col p-2 text-control-xs text-foreground"
      >
        <div class=":uno: flex flex-shrink-0 items-center justify-between gap-3">
          <span class=":uno: font-medium text-primary-strong">心情与天气</span>
          <VButton size="xs" variant="ghost" shape="circle" label="关闭心情与天气" @click="close">
            <template #icon>
              <X aria-hidden="true" />
            </template>
          </VButton>
        </div>

        <div class=":uno: min-h-0 overflow-y-auto py-2">
          <p class=":uno: mt-0 mb-3.5 text-foreground-secondary">记录心情、天气和位置</p>
          <fieldset :disabled="disabled || loading" class=":uno: m-0 min-w-0 border-0 p-0">
            <legend class=":uno: mb-2 font-medium">心情</legend>
            <div class=":uno: flex flex-wrap gap-1.5">
              <VButton
                v-for="mood in moods"
                :key="mood"
                size="xs"
                shape="round"
                :color="model?.mood === mood ? 'primary' : 'neutral'"
                :variant="model?.mood === mood ? 'soft' : 'outline'"
                :aria-pressed="model?.mood === mood"
                @click="updateField('mood', model?.mood === mood ? '' : mood)"
              >
                {{ mood }}
              </VButton>
            </div>
            <div class=":uno: my-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label class=":uno: flex flex-col gap-1.5">
                <span class=":uno: text-sm font-medium text-foreground-secondary">位置</span>
                <div
                  class=":uno: bg-surface relative box-border inline-flex h-[var(--ui-control-height-md)] w-full items-center overflow-hidden rounded-base border border-input transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
                >
                  <input
                    :value="model?.location || ''"
                    type="text"
                    maxlength="100"
                    placeholder="例如：北京市"
                    class=":uno: block w-full resize-none border-none bg-transparent px-[var(--ui-control-padding-x-md)] py-0 text-[length:var(--ui-control-font-size-md)] leading-[var(--ui-control-line-height-md)] text-foreground transition-all placeholder:text-foreground-muted focus:outline-hidden"
                    @input="updateField('location', ($event.target as HTMLInputElement).value)"
                  />
                </div>
              </label>
              <label class=":uno: flex flex-col gap-1.5">
                <span class=":uno: text-sm font-medium text-foreground-secondary">天气</span>
                <div
                  class=":uno: bg-surface relative box-border inline-flex h-[var(--ui-control-height-md)] w-full items-center overflow-hidden rounded-base border border-input transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
                >
                  <input
                    :value="model?.weather || ''"
                    type="text"
                    maxlength="64"
                    placeholder="例如：晴 · 22°C"
                    class=":uno: block w-full resize-none border-none bg-transparent px-[var(--ui-control-padding-x-md)] py-0 text-[length:var(--ui-control-font-size-md)] leading-[var(--ui-control-line-height-md)] text-foreground transition-all placeholder:text-foreground-muted focus:outline-hidden"
                    @input="updateField('weather', ($event.target as HTMLInputElement).value)"
                  />
                </div>
              </label>
            </div>
            <VButton
              size="sm"
              color="primary"
              variant="soft"
              :disabled="disabled || loading"
              :loading="loading"
              @click="locate"
            >
              <template #icon>
                <LocateFixed aria-hidden="true" />
              </template>
              {{ loading ? "正在获取位置和天气…" : "获取位置和天气" }}
            </VButton>
            <p v-if="message" class=":uno: mt-2.5 text-primary-strong" role="status">
              {{ message }}
            </p>
            <p class=":uno: mt-2.5 text-[11px] leading-[1.7] text-foreground-muted">
              点击获取会向
              <a
                class=":uno: underline hover:text-foreground-secondary"
                href="https://www.bigdatacloud.com/"
                target="_blank"
                rel="noopener noreferrer"
                >BigDataCloud</a
              >
              和
              <a
                class=":uno: underline hover:text-foreground-secondary"
                href="https://open-meteo.com/"
                target="_blank"
                rel="noopener noreferrer"
                >Open-Meteo</a
              >
              发送当前位置，仅保存地名和天气。发布后随瞬间的可见性展示。
            </p>
          </fieldset>
        </div>
        <div
          class=":uno: flex flex-shrink-0 items-center justify-between border-t border-border pt-3"
        >
          <VButton size="sm" color="neutral" @click="close">完成</VButton>
          <VButton size="sm" variant="ghost" :disabled="disabled" @click="clear">移除</VButton>
        </div>
      </div>
    </template>
  </VPopover>
</template>
