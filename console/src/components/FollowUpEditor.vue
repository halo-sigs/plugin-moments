<script setup lang="ts">
import { momentsConsoleApiClient, momentsUcApiClient } from "@/api";
import type { Moment } from "@/api/generated";
import { Toast, VButton, VModal } from "@halo-dev/components";
import { computed, ref, useId } from "vue";

const props = defineProps<{ moment: Moment; uc: boolean }>();
const emit = defineEmits<{
  (event: "saved", moment: Moment): void;
  (event: "close"): void;
}>();
const content = ref("");
const saving = ref(false);
const inputId = useId();
const valid = computed(() => !!content.value.trim() && content.value.trim().length <= 1000);

async function save() {
  if (!valid.value || saving.value) return;
  saving.value = true;
  try {
    const params = {
      name: props.moment.metadata.name,
      followUpRequest: { content: content.value.trim() },
    };
    const { data } = props.uc
      ? await momentsUcApiClient.moment.appendMyMomentFollowUp(params)
      : await momentsConsoleApiClient.moment.appendMomentFollowUp(params);
    emit("saved", data);
    Toast.success(data.spec.approved === false ? "后续已追加，等待审核" : "后续已追加");
    emit("close");
  } catch (error) {
    // Halo's API client shows request errors; retain the draft for retry.
    console.error("Failed to append moment follow-up", error);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <VModal title="后续" :width="520" :layer-closable="!saving" @close="emit('close')">
    <form class=":uno: text-control-md text-foreground" @submit.prevent="save">
      <p class=":uno: mt-0 mb-4 text-foreground-secondary">补充这条瞬间的最新进展或说明。</p>
      <label :for="inputId" class=":uno: mb-2 block font-medium">后续内容</label>
      <textarea
        :id="inputId"
        v-model="content"
        :disabled="saving"
        maxlength="1000"
        rows="5"
        placeholder="活动已结束，感谢大家参与。"
        autofocus
        class=":uno: block min-h-[140px] w-full resize-y rounded-base border border-input bg-surface p-2.5 text-control-md leading-[1.8] text-foreground placeholder:text-foreground-subtle focus:border-ring focus:outline-hidden focus:ring-1 focus:ring-ring"
        @keydown.ctrl.enter.prevent="save"
        @keydown.meta.enter.prevent="save"
      />
      <div
        class=":uno: mt-2.5 flex flex-wrap justify-between gap-2 text-control-xs text-foreground-muted"
      >
        <span>后续将记录添加时间，保留原内容。</span>
        <span>{{ content.length }}/1000</span>
      </div>
    </form>
    <template #footer>
      <div class=":uno: flex justify-end gap-2">
        <VButton :disabled="saving" @click="emit('close')">取消</VButton>
        <VButton color="primary" :disabled="!valid || saving" :loading="saving" @click="save">
          追加后续
        </VButton>
      </div>
    </template>
  </VModal>
</template>
