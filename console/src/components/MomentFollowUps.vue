<script setup lang="ts">
import { momentsConsoleApiClient, momentsUcApiClient } from "@/api";
import type { Moment, MomentFollowUp, UpdateFollowUpRequest } from "@/api/generated";
import { Dialog, IconGitBranch, Toast, VButton, VSpace } from "@halo-dev/components";
import { stores, utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { isAxiosError } from "axios";
import { computed, nextTick, ref, watch } from "vue";
import ReleaseTimePicker from "./ReleaseTimePicker.vue";

const props = defineProps<{ moment: Moment; uc: boolean }>();
const userStore = stores.currentUser();
const queryClient = useQueryClient();

const composerOpen = ref(false);
const draftContent = ref("");
const draftTime = ref<Date | null>(new Date());
const saving = ref(false);
const editing = ref<{
  original: MomentFollowUp;
  content: string;
  time: Date | null;
}>();
const updating = ref(false);
const deletingId = ref<string>();
const busy = computed(() => saving.value || updating.value || !!deletingId.value);
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const followUps = ref<MomentFollowUp[]>(props.moment.spec.followUps || []);

const isActiveOwner = computed(
  () =>
    !!userStore.currentUser &&
    !props.moment.metadata.deletionTimestamp &&
    userStore.currentUser.user.metadata.name === props.moment.spec.owner
);
const canEdit = computed(
  () =>
    isActiveOwner.value &&
    utils.permission.has([props.uc ? "uc:plugin:moments:publish" : "plugin:moments:manage"])
);
const canAppend = computed(() => canEdit.value && followUps.value.length < 100);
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
  (moment, previous) => {
    followUps.value = moment.spec.followUps || [];
    if (moment.metadata.name !== previous.metadata.name) {
      editing.value = undefined;
      composerOpen.value = false;
      draftContent.value = "";
      draftTime.value = null;
    } else if (
      editing.value &&
      !followUps.value.some((item) => item.id === editing.value?.original.id)
    ) {
      editing.value = undefined;
      Toast.warning("这条后续已被删除");
    }
  }
);

async function openComposer() {
  composerOpen.value = true;
  draftTime.value = new Date();
  await nextTick();
  textareaRef.value?.focus();
}

function closeComposer() {
  if (saving.value) {
    return;
  }
  composerOpen.value = false;
  draftContent.value = "";
  draftTime.value = null;
}

function refreshAfterSave(moment: Moment) {
  followUps.value = moment.spec.followUps || [];
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:summary"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:uc:summary"] });
}

function refreshIfMissing(error: unknown) {
  if (isAxiosError(error) && error.response?.status === 404) {
    queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  }
}

async function submitFollowUp() {
  if (!canSubmit.value) {
    return;
  }
  saving.value = true;
  try {
    const params = {
      name: props.moment.metadata.name,
      followUpRequest: {
        content: trimmedDraft.value,
        createdAt: draftTime.value?.toISOString(),
      },
    };
    const { data } = props.uc
      ? await momentsUcApiClient.moment.appendMyMomentFollowUp(params)
      : await momentsConsoleApiClient.moment.appendMomentFollowUp(params);
    if (props.moment.metadata.name === params.name) {
      refreshAfterSave(data);
      draftContent.value = "";
      composerOpen.value = false;
      draftTime.value = null;
    }
    Toast.success(data.spec.approved === false ? "后续已追加，等待审核" : "后续已追加");
  } catch (error) {
    console.error("Failed to append moment follow-up", error);
  } finally {
    saving.value = false;
  }
}

function editFollowUp(item: MomentFollowUp) {
  if (!canEdit.value || !item.id || editing.value || busy.value) {
    return;
  }
  editing.value = {
    original: { ...item },
    content: item.content,
    time: new Date(item.createdAt),
  };
}

function cancelEdit() {
  if (!updating.value) {
    editing.value = undefined;
  }
}

const changes = computed<UpdateFollowUpRequest | undefined>(() => {
  if (!editing.value || !canEdit.value) {
    return;
  }
  const { original, content, time } = editing.value;
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > 1000) {
    return;
  }
  const patch: UpdateFollowUpRequest = {};
  if (trimmed !== original.content) {
    patch.content = trimmed;
  }
  if (time && time.getTime() !== Date.parse(original.createdAt)) {
    if (!Number.isFinite(time.getTime()) || time.getTime() > Date.now()) {
      return;
    }
    patch.createdAt = time.toISOString();
  }
  // Clearing ReleaseTimePicker means using the current time when saving.
  return !time || patch.createdAt || patch.content ? patch : undefined;
});

async function saveEdit() {
  if (busy.value || !editing.value || !changes.value) {
    return;
  }
  const params = {
    name: props.moment.metadata.name,
    followUpId: editing.value.original.id,
    updateFollowUpRequest: editing.value.time
      ? changes.value
      : { ...changes.value, createdAt: new Date().toISOString() },
  };
  updating.value = true;
  try {
    const { data } = props.uc
      ? await momentsUcApiClient.moment.updateMyMomentFollowUp(params)
      : await momentsConsoleApiClient.moment.updateMomentFollowUp(params);
    if (props.moment.metadata.name === params.name) {
      refreshAfterSave(data);
      editing.value = undefined;
    }
    Toast.success(data.spec.approved === false ? "后续已更新，等待审核" : "后续已更新");
  } catch (error) {
    refreshIfMissing(error);
    console.error("Failed to update moment follow-up", error);
  } finally {
    updating.value = false;
  }
}

function confirmDeleteFollowUp(followUpId: string) {
  if (!followUpId || !canDelete.value || busy.value || editing.value) {
    return;
  }
  const name = props.moment.metadata.name;
  Dialog.warning({
    title: "确定要删除这条后续吗？",
    description: "删除后无法恢复，原文和其他后续会保留。",
    confirmText: "删除后续",
    confirmType: "danger",
    onConfirm: async () => {
      if (!canDelete.value || busy.value || editing.value || props.moment.metadata.name !== name) {
        return;
      }
      deletingId.value = followUpId;
      try {
        const params = { name, followUpId };
        const { data } = props.uc
          ? await momentsUcApiClient.moment.deleteMyMomentFollowUp(params)
          : await momentsConsoleApiClient.moment.deleteMomentFollowUp(params);
        if (props.moment.metadata.name === name) {
          followUps.value = data.spec.followUps || [];
        }
        queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
        Toast.success("后续已删除");
      } catch (error) {
        refreshIfMissing(error);
        throw error;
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
          <div
            v-if="editing && editing.original.id === followUp.id && canEdit"
            class=":uno: p-3 border border-border rounded-base bg-surface-subtle"
          >
            <div class=":uno: mb-2 flex flex-wrap gap-2 items-center justify-between">
              <span class=":uno: text-control-sm text-foreground font-medium">编辑后续</span>
              <ReleaseTimePicker v-model="editing.time" :disabled="updating" />
            </div>
            <textarea
              v-model="editing.content"
              aria-label="后续内容"
              maxlength="1000"
              rows="3"
              :disabled="updating"
              class=":uno: text-control-md text-foreground px-3 py-2 border border-input rounded-base bg-surface w-full block resize-y focus:outline-hidden focus:border-ring focus:ring-2 focus:ring-ring/25"
              @keydown.esc.prevent="!$event.isComposing && cancelEdit()"
              @keydown.ctrl.enter.prevent="!$event.isComposing && saveEdit()"
              @keydown.meta.enter.prevent="!$event.isComposing && saveEdit()"
            />
            <div class=":uno: mt-2 flex flex-wrap gap-2 items-center justify-between">
              <span class=":uno: text-control-xs text-foreground-muted tabular-nums">
                {{ editing.content.length }}/1000
              </span>
              <VSpace spacing="xs">
                <VButton size="xs" variant="ghost" :disabled="updating" @click="cancelEdit">
                  取消
                </VButton>
                <VButton
                  size="xs"
                  color="primary"
                  :disabled="!changes || busy"
                  :loading="updating"
                  @click="saveEdit"
                >
                  保存修改
                </VButton>
              </VSpace>
            </div>
          </div>
          <template v-else>
            <div class=":uno: flex flex-wrap gap-2 items-center">
              <time
                class=":uno: text-control-xs text-foreground-muted tabular-nums"
                :datetime="followUp.createdAt"
                :title="utils.date.format(followUp.createdAt)"
              >
                {{ utils.date.format(followUp.createdAt, "YYYY-MM-DD HH:mm") }}
              </time>
              <VButton
                v-if="canEdit && followUp.id"
                size="xs"
                variant="ghost"
                :disabled="busy || !!editing"
                @click="editFollowUp(followUp)"
              >
                编辑
              </VButton>
              <VButton
                v-if="canDelete && followUp.id"
                size="xs"
                variant="ghost"
                color="danger"
                :disabled="busy || !!editing"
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
          </template>
        </li>
      </ol>
    </div>

    <div
      v-if="composerOpen && canAppend"
      class=":uno: mt-2.5 p-3 border border-border rounded-base bg-surface-subtle"
    >
      <div class=":uno: mb-2 flex flex-wrap gap-2 items-center justify-between">
        <span class=":uno: text-control-sm text-foreground font-medium">追加后续</span>
        <ReleaseTimePicker v-model="draftTime" :disabled="saving" />
      </div>
      <textarea
        ref="textareaRef"
        v-model="draftContent"
        aria-label="后续内容"
        :disabled="saving"
        maxlength="1000"
        rows="3"
        placeholder="补充这条瞬间的最新进展或说明…（⌘/Ctrl + Enter 提交）"
        class=":uno: text-control-md text-foreground px-3 py-2 border border-input rounded-base bg-surface w-full block resize-y placeholder:text-foreground-muted focus:outline-hidden focus:border-ring focus:ring-2 focus:ring-ring/25"
        @keydown="handleKeydown"
      />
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
