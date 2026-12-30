<script setup lang="ts">
import { momentsConsoleApiClient, momentsUcApiClient } from "@/api";
import type { Moment, MomentFollowUp } from "@/api/generated";
import { Dialog, IconGitBranch, Toast, VButton, VSpace } from "@halo-dev/components";
import { stores, utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { computed, nextTick, ref, watch } from "vue";

const props = defineProps<{ moment: Moment; uc: boolean }>();
const userStore = stores.currentUser();
const queryClient = useQueryClient();

const composerOpen = ref(false);
const draftContent = ref("");
const saving = ref(false);
const deletingId = ref<string>();
const busy = computed(() => saving.value || !!deletingId.value);
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const followUps = ref<MomentFollowUp[]>(props.moment.spec.followUps || []);

const isActiveOwner = computed(
  () =>
    !!userStore.currentUser &&
    !props.moment.metadata.deletionTimestamp &&
    userStore.currentUser.user.metadata.name === props.moment.spec.owner
);
const canAppend = computed(
  () =>
    isActiveOwner.value &&
    followUps.value.length < 100 &&
    utils.permission.has([props.uc ? "uc:plugin:moments:publish" : "plugin:moments:manage"])
);
const canDelete = computed(
  () =>
    isActiveOwner.value &&
    utils.permission.has([props.uc ? "uc:plugin:moments:delete" : "plugin:moments:manage"])
);

const trimmedDraft = computed(() => draftContent.value.trim());
const canSubmit = computed(
  () =>
    canAppend.value &&
    Boolean(trimmedDraft.value) &&
    trimmedDraft.value.length <= 1000 &&
    !busy.value
);

watch(
  () => props.moment,
  (moment) => {
    followUps.value = moment.spec.followUps || [];
  }
);

async function openComposer() {
  composerOpen.value = true;
  await nextTick();
  textareaRef.value?.focus();
}

function closeComposer() {
  if (saving.value) {
    return;
  }
  composerOpen.value = false;
  draftContent.value = "";
}

async function submitFollowUp() {
  if (!canSubmit.value) {
    return;
  }
  saving.value = true;
  try {
    const params = {
      name: props.moment.metadata.name,
      followUpRequest: { content: trimmedDraft.value },
    };
    const { data } = props.uc
      ? await momentsUcApiClient.moment.appendMyMomentFollowUp(params)
      : await momentsConsoleApiClient.moment.appendMomentFollowUp(params);
    followUps.value = data.spec.followUps || [];
    draftContent.value = "";
    composerOpen.value = false;
    queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
    queryClient.invalidateQueries({ queryKey: ["plugin:moments:summary"] });
    queryClient.invalidateQueries({ queryKey: ["plugin:moments:uc:summary"] });
    Toast.success(data.spec.approved === false ? "后续已追加，等待审核" : "后续已追加");
  } catch (error) {
    console.error("Failed to append moment follow-up", error);
  } finally {
    saving.value = false;
  }
}

function confirmDeleteFollowUp(followUpId: string) {
  if (!followUpId || !canDelete.value || busy.value) {
    return;
  }
  const name = props.moment.metadata.name;
  Dialog.warning({
    title: "确定要删除这条后续吗？",
    description: "删除后无法恢复，原文和其他后续会保留。",
    confirmText: "删除后续",
    confirmType: "danger",
    onConfirm: async () => {
      if (!canDelete.value || busy.value || props.moment.metadata.name !== name) {
        return;
      }
      deletingId.value = followUpId;
      try {
        const params = { name, followUpId };
        const { data } = props.uc
          ? await momentsUcApiClient.moment.deleteMyMomentFollowUp(params)
          : await momentsConsoleApiClient.moment.deleteMomentFollowUp(params);
        followUps.value = data.spec.followUps || [];
        queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
        Toast.success("后续已删除");
      } finally {
        deletingId.value = undefined;
      }
    },
  });
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing) {
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    submitFollowUp();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    closeComposer();
  }
}

defineExpose({
  canAppend,
  composerOpen,
  openComposer,
});
</script>

<template>
  <section
    v-if="followUps.length || (composerOpen && canAppend)"
    class=":uno: mt-3.5"
    aria-label="后续"
    @dblclick.stop
  >
    <div v-if="followUps.length" class=":uno: pl-3.5 border-l-2 border-primary/35">
      <h3
        class=":uno: text-control-xs text-primary-strong font-medium m-0 mb-2.5 flex gap-1.5 items-center"
      >
        <IconGitBranch class=":uno: shrink-0 size-3.5" aria-hidden="true" />
        后续（{{ followUps.length }}）
      </h3>
      <ol class=":uno: m-0 p-0 list-none space-y-3">
        <li v-for="followUp in followUps" :key="followUp.id">
          <div class=":uno: flex gap-2 items-center">
            <time
              class=":uno: text-control-xs text-foreground-muted tabular-nums"
              :datetime="followUp.createdAt"
              :title="utils.date.format(followUp.createdAt)"
            >
              {{ utils.date.format(followUp.createdAt, "YYYY-MM-DD HH:mm") }}
            </time>
            <VButton
              v-if="canDelete && followUp.id"
              size="xs"
              variant="ghost"
              color="danger"
              :disabled="busy"
              :loading="deletingId === followUp.id"
              @click="confirmDeleteFollowUp(followUp.id)"
            >
              删除
            </VButton>
          </div>
          <p
            class=":uno: text-control-md text-foreground-secondary leading-[1.75] mb-0 mt-1 whitespace-pre-wrap break-anywhere"
          >
            {{ followUp.content }}
          </p>
        </li>
      </ol>
    </div>

    <div
      v-if="composerOpen && canAppend"
      class=":uno: mt-2.5 p-3 border border-border rounded-base bg-surface-subtle"
    >
      <div
        class=":uno: border border-input rounded-base bg-surface transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25"
      >
        <textarea
          ref="textareaRef"
          v-model="draftContent"
          :disabled="saving"
          maxlength="1000"
          rows="3"
          placeholder="补充这条瞬间的最新进展或说明…（⌘/Ctrl + Enter 提交）"
          class=":uno: text-control-md text-foreground px-3 py-2 border-none bg-transparent w-full block resize-y placeholder:text-foreground-muted focus:outline-hidden"
          @keydown="handleKeydown"
        />
      </div>
      <div class=":uno: mt-2 flex flex-wrap gap-2 items-center justify-between">
        <span class=":uno: text-control-xs text-foreground-muted tabular-nums">
          保留原内容并记录追加时间 · {{ draftContent.length }}/1000
        </span>
        <VSpace spacing="xs">
          <VButton size="xs" variant="ghost" :disabled="saving" @click="closeComposer">
            取消
          </VButton>
          <VButton
            size="xs"
            color="primary"
            :disabled="!canSubmit"
            :loading="saving"
            @click="submitFollowUp"
          >
            追加后续
          </VButton>
        </VSpace>
      </div>
    </div>
  </section>
</template>
