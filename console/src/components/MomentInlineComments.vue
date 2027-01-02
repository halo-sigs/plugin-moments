<script setup lang="ts">
import {
  selectCommentEditorProvider,
  useCommentProviders,
} from "@/composables/use-comment-providers";
import {
  countPendingInComments,
  filterCommentsForThread,
  hasMeaningfulCommentContent,
  sortCommentsForThread,
  type CommentFilterMode,
} from "@/utils/moment-comments";
import { consoleApiClient, coreApiClient, type ListedCommentList } from "@halo-dev/api-client";
import {
  IconCheck,
  IconClose,
  IconRefreshLine,
  IconSendPlaneFill,
  Toast,
  VButton,
  VLoading,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { chunk } from "es-toolkit";
import { computed, ref, shallowRef, toRef, watch } from "vue";
import MingcuteFullscreen2Line from "~icons/mingcute/fullscreen-2-line";
import MingcuteLockLine from "~icons/mingcute/lock-line";
import MomentCommentEditor from "./MomentCommentEditor.vue";
import MomentCommentThreadItem, { type InlineReplyTarget } from "./MomentCommentThreadItem.vue";

const props = defineProps<{
  momentName: string;
  momentOwnerName?: string;
  subjectRefKey: string;
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "expand-drawer"): void;
}>();

const queryClient = useQueryClient();

// Prefetch comment content & editor extension-point providers in parallel with comments.
const { editorProvider } = useCommentProviders();

const canViewComments = computed(() => utils.permission.has(["system:comments:view"]));
const canManageComments = computed(() => utils.permission.has(["system:comments:manage"]));

const filterMode = shallowRef<CommentFilterMode>("all");
const activeReplyTarget = ref<InlineReplyTarget | null>(null);
const approvingAll = shallowRef(false);

const rootComposerOpen = shallowRef(false);
const rootDraft = shallowRef("");
const rootPrivate = shallowRef(false);
const submittingRoot = shallowRef(false);
const rootEditorKey = shallowRef(0);

const isRootRichTextEditor = computed(
  () => selectCommentEditorProvider(editorProvider.value).isCustom
);
const canSubmitRoot = computed(
  () =>
    !submittingRoot.value &&
    hasMeaningfulCommentContent(rootDraft.value, { isRichText: isRootRichTextEditor.value })
);

const {
  data: commentsData,
  isLoading,
  isFetching,
  refetch,
} = useQuery<ListedCommentList>({
  queryKey: ["plugin:moments:inline-comments", toRef(props, "subjectRefKey")],
  enabled: canViewComments,
  queryFn: async () => {
    const { data } = await consoleApiClient.content.comment.listComments({
      fieldSelector: [`spec.subjectRef=${props.subjectRefKey}`],
      page: 1,
      size: 20,
      sort: ["metadata.creationTimestamp,desc"],
    });
    return data;
  },
  refetchOnWindowFocus: false,
});

const rawComments = computed(() => commentsData.value?.items ?? []);
const totalComments = computed(() => commentsData.value?.total ?? 0);
const hasMoreComments = computed(() => totalComments.value > rawComments.value.length);
const pendingSummary = computed(() => countPendingInComments(rawComments.value));

const visibleComments = computed(() => {
  const sorted = sortCommentsForThread(rawComments.value);
  return filterCommentsForThread(sorted, filterMode.value);
});

watch(
  () => pendingSummary.value.totalPending,
  (nextTotal) => {
    if (nextTotal === 0 && filterMode.value === "pending") {
      filterMode.value = "all";
    }
  }
);

function refreshComments() {
  refetch();
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
}

function refreshAllComments() {
  refreshComments();
  queryClient.invalidateQueries({
    queryKey: ["plugin:moments:inline-replies", props.momentName],
  });
}

async function handleApproveAll() {
  if (approvingAll.value || pendingSummary.value.totalPending === 0) {
    return;
  }
  approvingAll.value = true;
  const approvedTime = new Date().toISOString();

  try {
    const patchFactories: Array<() => Promise<unknown>> = [];

    for (const item of rawComments.value) {
      const name = item.comment.metadata.name;
      if (!item.comment.spec.approved) {
        patchFactories.push(() =>
          coreApiClient.content.comment.patchComment({
            name,
            jsonPatchInner: [
              { op: "add", path: "/spec/approved", value: true },
              { op: "add", path: "/spec/approvedTime", value: approvedTime },
            ],
          })
        );
      }

      if ((item.comment.status?.pendingReplyCount ?? 0) > 0) {
        const { data: replyPage } = await consoleApiClient.content.reply.listReplies({
          commentName: name,
          page: 1,
          size: 200,
        });
        for (const replyItem of replyPage.items ?? []) {
          if (!replyItem.reply.spec.approved) {
            const replyName = replyItem.reply.metadata.name;
            patchFactories.push(() =>
              coreApiClient.content.reply.patchReply({
                name: replyName,
                jsonPatchInner: [
                  { op: "add", path: "/spec/approved", value: true },
                  { op: "add", path: "/spec/approvedTime", value: approvedTime },
                ],
              })
            );
          }
        }
      }
    }

    if (patchFactories.length > 0) {
      const batches = chunk(patchFactories, 5);
      for (const batch of batches) {
        await Promise.all(batch.map((runPatch) => runPatch()));
      }
      Toast.success(hasMoreComments.value ? "已通过当前已加载的待审评论" : "已全部审核通过");
    }
    filterMode.value = "all";
    refreshAllComments();
  } catch (error) {
    console.error("Failed to approve all pending comments and replies", error);
    Toast.error("部分评论审核失败，请刷新后重试");
  } finally {
    approvingAll.value = false;
  }
}

function handleOpenRootComposer() {
  activeReplyTarget.value = null;
  rootComposerOpen.value = true;
}

function handleCloseRootComposer() {
  rootComposerOpen.value = false;
  rootDraft.value = "";
  rootPrivate.value = false;
  rootEditorKey.value += 1;
}

function handleRootEditorUpdate(value: { content: string; characterCount: number }) {
  rootDraft.value = value.content;
}

async function handleSubmitRootComment() {
  if (!canSubmitRoot.value) {
    return;
  }
  const content = rootDraft.value.trim();
  submittingRoot.value = true;
  try {
    await consoleApiClient.content.comment.createComment({
      commentRequest: {
        raw: content,
        content,
        allowNotification: true,
        hidden: rootPrivate.value,
        subjectRef: {
          group: "moment.halo.run",
          version: "v1alpha1",
          kind: "Moment",
          name: props.momentName,
        },
      },
    });
    Toast.success("评论已发布");
    handleCloseRootComposer();
    refreshAllComments();
  } catch (error) {
    console.error("Failed to create comment", error);
  } finally {
    submittingRoot.value = false;
  }
}
</script>

<template>
  <section
    class=":uno: moment-inline-comments border-t border-border rounded-b-[inherit]"
    aria-label="评论对话流"
    @dblclick.stop
  >
    <!-- Minimal Seamless Header Bar -->
    <div class=":uno: px-4 pb-2 pt-2.5 flex flex-wrap gap-2 items-center justify-between">
      <div class=":uno: flex gap-1 items-center" role="tablist" aria-label="评论状态筛选">
        <button
          type="button"
          role="tab"
          :aria-selected="filterMode === 'all'"
          class=":uno: text-control-xs px-2.5 py-1 border-0 rounded-full inline-flex gap-1.5 cursor-pointer transition-colors items-center"
          :class="
            filterMode === 'all'
              ? ':uno: bg-foreground text-surface font-medium'
              : ':uno: bg-transparent text-foreground-muted hover:bg-surface-muted hover:text-foreground'
          "
          @click="filterMode = 'all'"
        >
          <span>全部</span>
          <span
            class=":uno: tabular-nums"
            :class="filterMode === 'all' ? ':uno: opacity-80' : ':uno: text-foreground-muted'"
          >
            {{ totalComments }}
          </span>
        </button>

        <button
          v-if="pendingSummary.totalPending > 0"
          type="button"
          role="tab"
          :aria-selected="filterMode === 'pending'"
          class=":uno: text-control-xs px-2.5 py-1 border-0 rounded-full inline-flex gap-1.5 cursor-pointer transition-colors items-center"
          :class="
            filterMode === 'pending'
              ? ':uno: bg-warning-soft text-warning-strong font-medium ring-1 ring-warning/30'
              : ':uno: bg-transparent text-foreground-muted hover:bg-surface-muted hover:text-foreground'
          "
          @click="filterMode = 'pending'"
        >
          <span class=":uno: rounded-full bg-warning size-1.5" aria-hidden="true"></span>
          <span>待审核</span>
          <span class=":uno: tabular-nums">{{ pendingSummary.totalPending }}</span>
        </button>
      </div>

      <div class=":uno: flex gap-1 items-center">
        <VButton
          v-if="canManageComments && pendingSummary.totalPending > 0"
          size="xs"
          color="primary"
          variant="soft"
          :loading="approvingAll"
          @click="handleApproveAll"
        >
          <template #icon>
            <IconCheck />
          </template>
          {{ hasMoreComments ? "通过当前待审" : "全部通过" }}
        </VButton>
        <VButton
          size="xs"
          variant="ghost"
          shape="circle"
          label="刷新评论"
          :loading="isFetching"
          @click="refreshAllComments"
        >
          <template #icon>
            <IconRefreshLine />
          </template>
        </VButton>
        <VButton
          size="xs"
          variant="ghost"
          label="在侧边栏中完整管理评论"
          @click="emit('expand-drawer')"
        >
          <template #icon>
            <MingcuteFullscreen2Line />
          </template>
          完整管理
        </VButton>
        <VButton size="xs" variant="ghost" shape="circle" label="收起评论" @click="emit('close')">
          <template #icon>
            <IconClose />
          </template>
        </VButton>
      </div>
    </div>

    <div
      v-if="!canViewComments"
      class=":uno: text-control-xs text-foreground-muted px-4 py-4 text-center"
    >
      当前账号没有查看评论的权限
    </div>

    <div v-else-if="isLoading" class=":uno: py-4">
      <VLoading />
    </div>

    <template v-else>
      <div
        v-if="visibleComments.length === 0"
        class=":uno: text-control-xs text-foreground-muted px-4 py-4 text-center"
      >
        {{ filterMode === "pending" ? "当前瞬间没有待审核评论" : "暂无评论" }}
      </div>

      <ul v-else class=":uno: m-0 p-0 list-none divide-border/60 divide-y" role="list">
        <MomentCommentThreadItem
          v-for="item in visibleComments"
          :key="item.comment.metadata.name"
          :moment-name="momentName"
          :moment-owner-name="momentOwnerName"
          :item="item"
          :can-manage="canManageComments"
          :active-reply-target="activeReplyTarget"
          @open-reply="
            (target) => {
              handleCloseRootComposer();
              activeReplyTarget = target;
            }
          "
          @close-reply="activeReplyTarget = null"
          @changed="refreshComments"
        />
      </ul>

      <div
        v-if="totalComments > rawComments.length"
        class=":uno: text-control-xs text-foreground-muted px-4 py-2 border-t border-border/60 flex items-center justify-between"
      >
        <span>仅展示最新 {{ rawComments.length }} 条，共 {{ totalComments }} 条评论</span>
        <VButton size="xs" variant="ghost" @click="emit('expand-drawer')">
          在完整管理中查看全部
        </VButton>
      </div>

      <!-- Quiet Bottom Trigger -> Expanded Multiline Composer -->
      <div v-if="canManageComments" class=":uno: px-4 pb-3 pt-2">
        <div v-if="rootComposerOpen" class=":uno: space-y-2">
          <MomentCommentEditor
            :key="rootEditorKey"
            :auto-focus="true"
            :disabled="submittingRoot"
            placeholder="写一条评论…（⌘/Ctrl + Enter 发送）"
            @update="handleRootEditorUpdate"
            @submit="handleSubmitRootComment"
            @cancel="handleCloseRootComposer"
          />
          <div class=":uno: flex flex-wrap gap-2 items-center justify-between">
            <button
              type="button"
              class=":uno: text-control-xs px-2 py-1 border rounded-sm inline-flex gap-1 cursor-pointer transition-colors items-center"
              :class="
                rootPrivate
                  ? ':uno: text-foreground font-medium border-border-strong bg-surface-muted'
                  : ':uno: text-foreground-muted border-transparent bg-transparent hover:text-foreground hover:bg-surface-hover'
              "
              @click="rootPrivate = !rootPrivate"
            >
              <MingcuteLockLine class=":uno: size-3" />
              <span>{{ rootPrivate ? "私密评论" : "公开评论" }}</span>
            </button>
            <div class=":uno: flex gap-1.5 items-center">
              <VButton
                size="xs"
                variant="ghost"
                :disabled="submittingRoot"
                @click="handleCloseRootComposer"
              >
                取消
              </VButton>
              <VButton
                size="xs"
                color="primary"
                :disabled="!canSubmitRoot"
                :loading="submittingRoot"
                @click="handleSubmitRootComment"
              >
                <template #icon>
                  <IconSendPlaneFill />
                </template>
                发表
              </VButton>
            </div>
          </div>
        </div>

        <button
          v-else
          type="button"
          class=":uno: text-control-sm text-foreground-muted px-3 py-1.5 border border-border rounded-base bg-surface flex w-full cursor-text transition-colors items-center justify-between hover:border-border-strong"
          @click="handleOpenRootComposer"
        >
          <span>写一条评论…</span>
          <span class=":uno: text-control-xs text-foreground-muted/80">点击展开</span>
        </button>
      </div>
    </template>
  </section>
</template>
