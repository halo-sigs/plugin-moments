<script setup lang="ts">
import { momentsConsoleApiClient, momentsUcApiClient } from "@/api";
import type { Moment } from "@/api/generated";
import { Toast, VButton, VModal, VSpace } from "@halo-dev/components";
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
      <div
        class=":uno: bg-surface relative box-border w-full overflow-hidden rounded-base border border-input transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
      >
        <textarea
          :id="inputId"
          v-model="content"
          :disabled="saving"
          maxlength="1000"
          rows="5"
          placeholder="补充后续进展或说明"
          autofocus
          class=":uno: block min-h-[140px] w-full resize-y border-none bg-transparent px-[var(--ui-control-padding-x-md)] py-2 text-[length:var(--ui-control-font-size-md)] leading-[var(--ui-control-line-height-md)] text-foreground transition-all placeholder:text-foreground-muted focus:outline-hidden"
          @keydown.ctrl.enter.prevent="save"
          @keydown.meta.enter.prevent="save"
        />
      </div>
      <div
        class=":uno: mt-2.5 flex flex-wrap justify-between gap-2 text-control-xs text-foreground-muted"
      >
        <span>后续将记录添加时间，保留原内容。</span>
        <span>{{ content.length }}/1000</span>
      </div>
    </form>
    <template #footer>
      <VSpace>
        <VButton color="primary" :disabled="!valid || saving" :loading="saving" @click="save">
          追加后续
        </VButton>
        <VButton :disabled="saving" @click="emit('close')">取消</VButton>
      </VSpace>
    </template>
  </VModal>
</template>
