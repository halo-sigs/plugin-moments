<script setup lang="ts">
import { momentsConsoleApiClient, momentsUcApiClient } from "@/api";
import type {
  FollowUpRequest,
  Moment,
  MomentFollowUp,
  UpdateFollowUpRequest,
} from "@/api/generated";
import ShikiDirective from "@/plugin-supports/shiki/directive";
import { getFollowUpSummaryText, resolveFollowUpInitialHtml } from "@/utils/follow-up";
import {
  Dialog,
  IconArrowDownLine,
  IconArrowRight,
  IconGitBranch,
  Toast,
  VButton,
} from "@halo-dev/components";
import { stores, utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { isAxiosError } from "axios";
import { computed, inject, ref, shallowRef, watch } from "vue";
import MingcuteAddLine from "~icons/mingcute/add-line";
import MingcuteDelete2Line from "~icons/mingcute/delete-2-line";
import MingcuteEdit2Line from "~icons/mingcute/edit-2-line";
import FollowUpEditor, { type FollowUpEditorPayload } from "./FollowUpEditor.vue";

const props = defineProps<{ moment: Moment; uc: boolean }>();
const userStore = stores.currentUser();
const queryClient = useQueryClient();
const tagContext = inject<{ updateTagQuery?: (tag: string) => void } | null>("tag", null);

const collapsed = shallowRef(false);
const composerOpen = shallowRef(false);
const saving = shallowRef(false);
const editingId = shallowRef<string>();
const updating = shallowRef(false);
const deletingId = shallowRef<string>();
const busy = computed(() => saving.value || updating.value || Boolean(deletingId.value));
const followUps = ref<MomentFollowUp[]>(props.moment.spec.followUps || []);
const hasFollowUps = computed(() => followUps.value.length > 0);
const latestFollowUp = computed(() => followUps.value[followUps.value.length - 1]);
const latestFollowUpPreview = computed(() => getFollowUpSummaryText(latestFollowUp.value));
const latestFollowUpTime = computed(() => {
  const createdAt = latestFollowUp.value?.createdAt;
  if (!createdAt) {
    return "";
  }
  return utils.date.format(createdAt, "YYYY-MM-DD HH:mm");
});

const isActiveTarget = computed(() => {
  if (!userStore.currentUser) {
    return false;
  }
  if (props.moment.metadata.deletionTimestamp) {
    return false;
  }
  if (!props.uc) {
    return true;
  }
  return userStore.currentUser.user.metadata.name === props.moment.spec.owner;
});

const canEdit = computed(
  () =>
    isActiveTarget.value &&
    utils.permission.has([props.uc ? "uc:plugin:moments:publish" : "plugin:moments:manage"])
);
const canAppend = computed(() => canEdit.value && followUps.value.length < 100);
const canDelete = computed(
  () =>
    isActiveTarget.value &&
    utils.permission.has([props.uc ? "uc:plugin:moments:delete" : "plugin:moments:manage"])
);

function canStartMutation(): boolean {
  if (busy.value) {
    return false;
  }
  return !editingId.value;
}

watch(
  () => props.moment,
  (moment, previous) => {
    followUps.value = moment.spec.followUps || [];
    if (moment.metadata.name !== previous.metadata.name) {
      collapsed.value = false;
      editingId.value = undefined;
      composerOpen.value = false;
      return;
    }
    if (editingId.value && !followUps.value.some((item) => item.id === editingId.value)) {
      editingId.value = undefined;
      Toast.warning("这条后续已被删除");
    }
  }
);

function toggleCollapsed() {
  collapsed.value = !collapsed.value;
}

function openComposer() {
  if (!canAppend.value) {
    return;
  }
  collapsed.value = false;
  composerOpen.value = true;
}

function closeComposer() {
  if (saving.value) {
    return;
  }
  composerOpen.value = false;
}

function invalidateFollowUpQueries() {
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:summary"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:uc:summary"] });
  queryClient.invalidateQueries({ queryKey: ["moments-tags"] });
}

function refreshAfterSave(moment: Moment) {
  followUps.value = moment.spec.followUps || [];
  invalidateFollowUpQueries();
}

function refreshIfMissing(error: unknown) {
  if (isAxiosError(error) && error.response?.status === 404) {
    queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  }
}

async function submitFollowUp(payload: FollowUpEditorPayload) {
  if (!canAppend.value || busy.value) {
    return;
  }
  const followUpRequest: FollowUpRequest = {};
  if (payload.html !== undefined) {
    followUpRequest.html = payload.html;
  }
  if (payload.content !== undefined) {
    followUpRequest.content = payload.content;
  }
  if (payload.createdAt !== undefined) {
    followUpRequest.createdAt = payload.createdAt;
  }
  if (!followUpRequest.html && !followUpRequest.content) {
    return;
  }
  saving.value = true;
  try {
    const params = {
      name: props.moment.metadata.name,
      followUpRequest,
    };
    const { data } = props.uc
      ? await momentsUcApiClient.moment.appendMyMomentFollowUp(params)
      : await momentsConsoleApiClient.moment.appendMomentFollowUp(params);
    if (props.moment.metadata.name === params.name) {
      refreshAfterSave(data);
      composerOpen.value = false;
    }
    Toast.success(data.spec.approved === false ? "后续已追加，等待审核" : "后续已追加");
  } catch (error) {
    console.error("Failed to append moment follow-up", error);
  } finally {
    saving.value = false;
  }
}

function editFollowUp(item: MomentFollowUp) {
  if (!canEdit.value || !item.id || !canStartMutation()) {
    return;
  }
  collapsed.value = false;
  editingId.value = item.id;
}

function cancelEdit() {
  if (!updating.value) {
    editingId.value = undefined;
  }
}

async function saveEdit(followUpId: string, payload: FollowUpEditorPayload) {
  if (!canEdit.value || busy.value || editingId.value !== followUpId) {
    return;
  }
  const updateFollowUpRequest: UpdateFollowUpRequest = {};
  if (payload.html !== undefined) {
    updateFollowUpRequest.html = payload.html;
  }
  if (payload.content !== undefined) {
    updateFollowUpRequest.content = payload.content;
  }
  if (payload.createdAt !== undefined) {
    updateFollowUpRequest.createdAt = payload.createdAt;
  }
  const hasChange =
    Boolean(updateFollowUpRequest.html) ||
    Boolean(updateFollowUpRequest.content) ||
    Boolean(updateFollowUpRequest.createdAt);
  if (!hasChange) {
    return;
  }
  const params = {
    name: props.moment.metadata.name,
    followUpId,
    updateFollowUpRequest,
  };
  updating.value = true;
  try {
    const { data } = props.uc
      ? await momentsUcApiClient.moment.updateMyMomentFollowUp(params)
      : await momentsConsoleApiClient.moment.updateMomentFollowUp(params);
    if (props.moment.metadata.name === params.name) {
      refreshAfterSave(data);
      editingId.value = undefined;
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
  if (!followUpId || !canDelete.value || !canStartMutation()) {
    return;
  }
  const name = props.moment.metadata.name;
  Dialog.warning({
    title: "确定要删除这条后续吗？",
    description: "删除后无法恢复，原文和其他后续会保留。",
    confirmText: "删除后续",
    confirmType: "danger",
    onConfirm: async () => {
      if (!canDelete.value || !canStartMutation()) {
        return;
      }
      if (props.moment.metadata.name !== name) {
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
        invalidateFollowUpQueries();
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

function handleContentClick(event: MouseEvent) {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const tagLink = target.closest("a.tag");
  if (!tagLink) {
    return;
  }
  event.preventDefault();
  const tagName = tagLink.textContent?.trim();
  if (tagName && tagContext?.updateTagQuery) {
    tagContext.updateTagQuery(tagName);
  }
}

const vLazy = {
  mounted: (el: HTMLElement) => {
    el.querySelectorAll("iframe").forEach((iframe) => {
      iframe.loading = "lazy";
    });
    el.querySelectorAll<HTMLImageElement>("img,image").forEach((img) => {
      img.loading = "lazy";
    });
    el.querySelectorAll<HTMLMediaElement>("video,audio").forEach((media) => {
      media.autoplay = false;
      media.preload = "metadata";
    });
  },
};

defineOptions({
  directives: {
    shiki: ShikiDirective,
  },
});

defineExpose({
  canAppend,
  composerOpen,
  hasFollowUps,
  openComposer,
});
</script>

<template>
  <section
    v-if="hasFollowUps || (composerOpen && canAppend)"
    class=":uno: mt-3.5"
    :class="hasFollowUps ? ':uno: pt-3 border-t border-border' : ''"
    aria-label="后续"
    @dblclick.stop
  >
    <div v-if="hasFollowUps">
      <div class=":uno: mb-2 flex gap-2 items-center justify-between">
        <button
          type="button"
          class=":uno: text-control-xs text-foreground-secondary font-medium px-1.5 py-0.5 border-0 rounded-sm bg-transparent inline-flex gap-1.5 cursor-pointer transition-colors items-center hover:text-foreground -ml-1.5 hover:bg-surface-hover"
          :aria-expanded="!collapsed"
          @click="toggleCollapsed"
        >
          <IconArrowRight
            v-if="collapsed"
            class=":uno: text-foreground-muted shrink-0 size-3.5"
            aria-hidden="true"
          />
          <IconArrowDownLine
            v-else
            class=":uno: text-foreground-muted shrink-0 size-3.5"
            aria-hidden="true"
          />
          <IconGitBranch class=":uno: text-primary-strong shrink-0 size-3.5" aria-hidden="true" />
          <span>后续</span>
          <span
            class=":uno: text-[11px] text-foreground-muted leading-none px-1.5 py-0.5 rounded-full bg-surface-muted tabular-nums"
          >
            {{ followUps.length }}
          </span>
        </button>

        <VButton v-if="canAppend && !composerOpen" size="xs" variant="ghost" @click="openComposer">
          <template #icon>
            <MingcuteAddLine />
          </template>
          追加
        </VButton>
      </div>

      <button
        v-if="collapsed"
        type="button"
        class=":uno: text-control-xs text-foreground-muted px-3 py-2 text-left border-0 rounded-base bg-surface-subtle w-full block cursor-pointer truncate transition-colors hover:text-foreground-secondary hover:bg-surface-hover"
        @click="collapsed = false"
      >
        {{ latestFollowUpTime ? `最新（${latestFollowUpTime}）：` : "最新："
        }}{{ latestFollowUpPreview }}
      </button>

      <ol v-else class=":uno: m-0 p-0 list-none space-y-2">
        <li v-for="followUp in followUps" :key="followUp.id">
          <FollowUpEditor
            v-if="editingId && editingId === followUp.id && canEdit"
            :uc="uc"
            mode="edit"
            :initial-html="resolveFollowUpInitialHtml(followUp)"
            :original-created-at="followUp.createdAt"
            :submitting="updating"
            :disabled="busy && !updating"
            @submit="saveEdit(followUp.id, $event)"
            @cancel="cancelEdit"
          />
          <div
            v-else
            class=":uno: moment-follow-up-item px-3 py-2.5 rounded-base bg-surface-subtle flex gap-2 transition-colors items-start justify-between"
          >
            <div class=":uno: flex-1 min-w-0">
              <div
                v-if="followUp.html"
                v-lazy
                v-shiki
                class=":uno: halo-content halo-content-sm moment-preview-html overflow-x-auto"
                @click="handleContentClick"
                v-html="followUp.html"
              ></div>
              <p
                v-else
                class=":uno: text-control-md text-foreground leading-[1.75] m-0 whitespace-pre-wrap break-anywhere"
              >
                {{ followUp.content }}
              </p>
              <time
                class=":uno: text-control-xs text-foreground-muted mt-1.5 block tabular-nums"
                :datetime="followUp.createdAt"
                :title="utils.date.format(followUp.createdAt)"
              >
                {{ utils.date.format(followUp.createdAt, "YYYY-MM-DD HH:mm") }}
              </time>
            </div>

            <div
              v-if="(canEdit || canDelete) && followUp.id"
              class=":uno: moment-follow-up-actions flex shrink-0 gap-0.5 items-center -mr-1 -mt-0.5"
              :class="deletingId === followUp.id ? ':uno: moment-follow-up-actions--visible' : ''"
            >
              <VButton
                v-if="canEdit"
                size="xs"
                variant="ghost"
                shape="circle"
                label="编辑后续"
                :disabled="busy || Boolean(editingId)"
                @click="editFollowUp(followUp)"
              >
                <template #icon>
                  <MingcuteEdit2Line />
                </template>
              </VButton>
              <VButton
                v-if="canDelete"
                size="xs"
                variant="ghost"
                color="danger"
                shape="circle"
                label="删除后续"
                :disabled="busy || Boolean(editingId)"
                :loading="deletingId === followUp.id"
                @click="confirmDeleteFollowUp(followUp.id)"
              >
                <template #icon>
                  <MingcuteDelete2Line />
                </template>
              </VButton>
            </div>
          </div>
        </li>
      </ol>
    </div>

    <div v-if="composerOpen && canAppend" :class="hasFollowUps ? ':uno: mt-2.5' : ''">
      <FollowUpEditor
        :uc="uc"
        mode="append"
        :submitting="saving"
        :disabled="busy && !saving"
        @submit="submitFollowUp"
        @cancel="closeComposer"
      />
    </div>
  </section>
</template>
