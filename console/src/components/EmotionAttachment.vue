<script setup lang="ts">
import type { MomentEmotion } from "@/api/generated";
import { normalizeEmotion } from "@/utils/emotional-attachment";
import { VTag } from "@halo-dev/components";
import { computed } from "vue";
import MingcuteLocationLine from "~icons/mingcute/location-line";
import MingcuteSunCloudyLine from "~icons/mingcute/sun-cloudy-line";

const props = defineProps<{ value?: MomentEmotion }>();
const emotion = computed(() => normalizeEmotion(props.value));
</script>

<template>
  <div
    v-if="emotion"
    class=":uno: mt-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-2 text-control-xs leading-[1.7] text-foreground-muted"
    aria-label="心情与天气"
  >
    <VTag v-if="emotion.mood" color="primary" variant="soft" size="md" rounded>
      {{ emotion.mood }}
    </VTag>
    <span
      v-if="emotion.weather"
      class=":uno: inline-flex items-center gap-1.5 break-anywhere"
      :title="
        emotion.weatherSource === 'open-meteo'
          ? '天气数据来自 Open-Meteo（https://open-meteo.com/）'
          : undefined
      "
    >
      <MingcuteSunCloudyLine class=":uno: size-3.5 shrink-0" aria-hidden="true" />{{
        emotion.weather
      }}
    </span>
    <span v-if="emotion.location" class=":uno: inline-flex items-center gap-1.5 break-anywhere">
      <MingcuteLocationLine class=":uno: size-3.5 shrink-0" aria-hidden="true" />{{
        emotion.location
      }}
    </span>
  </div>
</template>
