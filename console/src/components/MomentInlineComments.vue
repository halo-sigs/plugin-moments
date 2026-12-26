<script setup lang="ts">
import {
  consoleApiClient,
  coreApiClient,
  type ListedComment,
  type ListedCommentList,
} from "@halo-dev/api-client";
import {
  Dialog,
  IconClose,
  IconDeleteBin,
  IconMessage,
  IconRefreshLine,
  Toast,
  VAvatar,
  VButton,
  VLoading,
  VStatusDot,
  VTag,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { computed, ref } from "vue";
import LucideCheck from "~icons/lucide/check";
import LucideMaximize2 from "~icons/lucide/maximize-2";
import LucideReply from "~icons/lucide/reply";
import LucideSend from "~icons/lucide/send";

const props = defineProps<{
  momentName: string;
  subjectRefKey: string;
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "expand-drawer"): void;
}>();

const queryClient = useQueryClient();

const canViewComments = computed(() => utils.permission.has(["system:comments:view"]));
const canManageComments = computed(() => utils.permission.has(["system:comments:manage"]));

const replyTarget = ref<ListedComment | null>(null);
const draftText = ref("");
const submitting = ref(false);
const approvingName = ref<string | null>(null);

const {
  data: commentsData,
  isLoading,
  isFetching,
  refetch,
} = useQuery<ListedCommentList>({
  queryKey: ["plugin:moments:inline-comments", () => props.subjectRefKey],
  enabled: canViewComments,
  queryFn: async () => {
    const { data } = await consoleApiClient.content.comment.listComments({
      fieldSelector: [`spec.subjectRef=${props.subjectRefKey}`],
      page: 1,
      size: 10,
      sort: ["metadata.creationTimestamp,desc"],
    });
    return data;
  },
  refetchOnWindowFocus: false,
});

const comments = computed(() => commentsData.value?.items ?? []);
const totalComments = computed(() => commentsData.value?.total ?? 0);

function refreshRelatedQueries() {
  refetch();
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
}

async function handleApprove(item: ListedComment) {
  const name = item.comment.metadata.name;
  if (!name || approvingName.value === name) {
    return;
  }
  approvingName.value = name;
  try {
    await coreApiClient.content.comment.patchComment({
      name,
      jsonPatchInner: [
        {
          op: "add",
          path: "/spec/approved",
          value: true,
        },
      ],
    });
    Toast.success("评论已审核通过");
    refreshRelatedQueries();
  } catch (error) {
    console.error("Failed to approve comment", error);
  } finally {
    approvingName.value = null;
  }
}

function handleDelete(item: ListedComment) {
  const name = item.comment.metadata.name;
  if (!name) {
    return;
  }
  Dialog.warning({
    title: "确定要删除这条评论吗？",
    description: "删除后将无法恢复，该评论下的回复也会被一并删除。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await coreApiClient.content.comment.deleteComment({ name });
        Toast.success("评论已删除");
        if (replyTarget.value?.comment.metadata.name === name) {
          replyTarget.value = null;
        }
        refreshRelatedQueries();
      } catch (error) {
        console.error("Failed to delete comment", error);
      }
    },
  });
}

async function handleSubmit() {
  const text = draftText.value.trim();
  if (!text || submitting.value) {
    return;
  }
  submitting.value = true;
  try {
    if (replyTarget.value?.comment.metadata.name) {
      await consoleApiClient.content.comment.createReply({
        name: replyTarget.value.comment.metadata.name,
        replyRequest: {
          raw: text,
          content: text,
          allowNotification: true,
        },
      });
      Toast.success("回复成功");
    } else {
      await consoleApiClient.content.comment.createComment({
        commentRequest: {
          raw: text,
          content: text,
          allowNotification: true,
          subjectRef: {
            group: "moment.halo.run",
            version: "v1alpha1",
            kind: "Moment",
            name: props.momentName,
          },
        },
      });
      Toast.success("评论已发布");
    }
    draftText.value = "";
    replyTarget.value = null;
    refreshRelatedQueries();
  } catch (error) {
    console.error("Failed to submit comment or reply", error);
  } finally {
    submitting.value = false;
  }
}

function handleInputEnter(event: KeyboardEvent) {
  if (event.isComposing) {
    return;
  }
  event.preventDefault();
  handleSubmit();
}

function resolveAuthorName(item: ListedComment): string {
  return (
    item.owner?.displayName ||
    item.comment.spec.owner?.displayName ||
    item.comment.spec.owner?.name ||
    "匿名用户"
  );
}

function resolveCommentTime(item: ListedComment): string {
  const time = item.comment.spec.creationTime || item.comment.metadata.creationTimestamp;
  return time ? utils.date.timeAgo(time) || "" : "";
}

function resolveCommentTimeFull(item: ListedComment): string {
  const time = item.comment.spec.creationTime || item.comment.metadata.creationTimestamp;
  return time ? utils.date.format(time) : "";
}
</script>

<template>
  <section
    class=":uno: mt-3 p-3 border border-border rounded-base bg-surface-subtle"
    aria-label="评论列表"
    @dblclick.stop
  >
    <div class=":uno: mb-2.5 flex gap-2 items-center justify-between">
      <div class=":uno: text-control-xs text-foreground font-medium flex gap-1.5 items-center">
        <IconMessage class=":uno: text-foreground-muted size-3.5" />
        <span>评论（{{ totalComments }}）</span>
      </div>
      <div class=":uno: flex gap-1 items-center">
        <VButton
          size="xs"
          variant="ghost"
          shape="circle"
          label="刷新评论"
          :loading="isFetching"
          @click="refetch()"
        >
          <template #icon>
            <IconRefreshLine />
          </template>
        </VButton>
        <VButton
          size="xs"
          variant="ghost"
          label="在侧边栏中放大查看全部评论"
          @click="emit('expand-drawer')"
        >
          <template #icon>
            <LucideMaximize2 />
          </template>
          放大查看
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
      class=":uno: text-control-xs text-foreground-muted py-3 text-center"
    >
      当前账号没有查看评论的权限
    </div>

    <VLoading v-else-if="isLoading" />

    <template v-else>
      <div
        v-if="comments.length === 0"
        class=":uno: text-control-xs text-foreground-muted py-3 text-center"
      >
        暂无评论
      </div>

      <ul v-else class=":uno: m-0 p-0 list-none space-y-2" role="list">
        <li
          v-for="item in comments"
          :key="item.comment.metadata.name"
          class=":uno: p-2.5 border border-border rounded-sm bg-surface"
        >
          <div class=":uno: flex gap-2 items-start justify-between">
            <div class=":uno: flex gap-2 min-w-0 items-start">
              <VAvatar
                :src="item.owner?.avatar"
                :alt="resolveAuthorName(item)"
                size="xs"
                circle
                class=":uno: mt-0.5 shrink-0"
              />
              <div class=":uno: min-w-0">
                <div class=":uno: flex flex-wrap gap-x-2 gap-y-0.5 items-center">
                  <span class=":uno: text-control-xs text-foreground font-medium truncate">
                    {{ resolveAuthorName(item) }}
                  </span>
                  <span
                    class=":uno: text-control-xs text-foreground-muted"
                    :title="resolveCommentTimeFull(item)"
                  >
                    {{ resolveCommentTime(item) }}
                  </span>
                </div>
                <div
                  v-if="
                    !item.comment.spec.approved ||
                    item.comment.status?.replyCount ||
                    item.comment.status?.pendingReplyCount
                  "
                  class=":uno: mt-0.5 flex flex-wrap gap-1.5 items-center"
                >
                  <VStatusDot v-if="!item.comment.spec.approved" color="warning" text="待审核" />
                  <VTag v-if="item.comment.status?.replyCount" size="sm" variant="soft">
                    {{ item.comment.status.replyCount }} 条回复
                  </VTag>
                  <VTag
                    v-if="item.comment.status?.pendingReplyCount"
                    size="sm"
                    color="warning"
                    variant="soft"
                  >
                    {{ item.comment.status.pendingReplyCount }} 条回复待审
                  </VTag>
                </div>
              </div>
            </div>

            <div v-if="canManageComments" class=":uno: flex shrink-0 gap-0.5 items-center">
              <VButton
                v-if="!item.comment.spec.approved"
                size="xs"
                color="primary"
                variant="soft"
                :loading="approvingName === item.comment.metadata.name"
                @click="handleApprove(item)"
              >
                <template #icon>
                  <LucideCheck />
                </template>
                通过
              </VButton>
              <VButton
                size="xs"
                variant="ghost"
                shape="circle"
                label="回复此评论"
                @click="replyTarget = item"
              >
                <template #icon>
                  <LucideReply />
                </template>
              </VButton>
              <VButton
                size="xs"
                variant="ghost"
                color="danger"
                shape="circle"
                label="删除评论"
                @click="handleDelete(item)"
              >
                <template #icon>
                  <IconDeleteBin />
                </template>
              </VButton>
            </div>
          </div>

          <p
            class=":uno: text-control-md text-foreground-secondary leading-[1.6] mb-0 mt-1.5 whitespace-pre-wrap break-anywhere"
          >
            {{ item.comment.spec.raw }}
          </p>
        </li>
      </ul>

      <div
        v-if="totalComments > comments.length"
        class=":uno: text-control-xs text-foreground-muted mt-2 flex items-center justify-between"
      >
        <span>仅展示最新 {{ comments.length }} 条，共 {{ totalComments }} 条评论</span>
        <VButton size="xs" variant="ghost" @click="emit('expand-drawer')">
          在侧边栏查看全部
        </VButton>
      </div>

      <div v-if="canManageComments" class=":uno: mt-2.5">
        <div
          v-if="replyTarget"
          class=":uno: text-control-xs text-primary-strong mb-1.5 flex items-center justify-between"
        >
          <span>正在回复：{{ resolveAuthorName(replyTarget) }}</span>
          <VButton size="xs" variant="ghost" @click="replyTarget = null">取消回复</VButton>
        </div>
        <div class=":uno: flex gap-2 items-center">
          <div
            class=":uno: border border-input rounded-base bg-surface flex-1 transition-all focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25"
          >
            <input
              v-model="draftText"
              type="text"
              :disabled="submitting"
              :placeholder="
                replyTarget
                  ? `回复 ${resolveAuthorName(replyTarget)}…（Enter 发送）`
                  : '快速发表一条评论…（Enter 发送）'
              "
              class=":uno: text-control-sm text-foreground px-control-x-sm border-none bg-transparent h-control-sm w-full block placeholder:text-foreground-muted focus:outline-hidden"
              @keydown.enter="handleInputEnter"
            />
          </div>
          <VButton
            size="sm"
            color="primary"
            :disabled="!draftText.trim() || submitting"
            :loading="submitting"
            @click="handleSubmit"
          >
            <template #icon>
              <LucideSend />
            </template>
            {{ replyTarget ? "回复" : "发送" }}
          </VButton>
        </div>
      </div>
    </template>
  </section>
</template>
