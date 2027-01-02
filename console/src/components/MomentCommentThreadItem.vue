<script setup lang="ts">
import {
  selectCommentEditorProvider,
  useCommentProviders,
} from "@/composables/use-comment-providers";
import {
  findQuotedReply,
  hasMeaningfulCommentContent,
  resolveCommentAuthorName,
  resolveCommentDisplayContent,
} from "@/utils/moment-comments";
import {
  consoleApiClient,
  coreApiClient,
  type ListedComment,
  type ListedReply,
} from "@halo-dev/api-client";
import {
  Dialog,
  IconArrowDownLine,
  IconArrowRight,
  IconCheck,
  IconMore,
  IconReplyLine,
  IconSendPlaneFill,
  Toast,
  VAvatar,
  VButton,
  VDropdown,
  VDropdownDivider,
  VDropdownItem,
  VLoading,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { isAxiosError } from "axios";
import { computed, nextTick, ref, shallowRef, toRef, watch } from "vue";
import MingcuteLockLine from "~icons/mingcute/lock-line";
import MomentCommentAuthor from "./MomentCommentAuthor.vue";
import MomentCommentContent from "./MomentCommentContent.vue";
import MomentCommentEditor from "./MomentCommentEditor.vue";

export interface InlineReplyTarget {
  commentName: string;
  quoteReplyName?: string;
  quoteAuthorName: string;
}

interface InlineEditState {
  kind: "comment" | "reply";
  name: string;
  version: number;
  initialRaw: string;
  text: string;
}

const props = defineProps<{
  momentName: string;
  momentOwnerName?: string;
  item: ListedComment;
  canManage: boolean;
  activeReplyTarget: InlineReplyTarget | null;
}>();

const emit = defineEmits<{
  (event: "open-reply", target: InlineReplyTarget): void;
  (event: "close-reply"): void;
  (event: "changed"): void;
}>();

const queryClient = useQueryClient();
const { editorProvider } = useCommentProviders();

const commentName = computed(() => props.item.comment.metadata.name);
const isCommentPending = computed(() => !props.item.comment.spec.approved);
const isCommentPrivate = computed(() => Boolean(props.item.comment.spec.hidden));
const isCommentPinned = computed(() => Boolean(props.item.comment.spec.top));
const replyCount = computed(() => props.item.comment.status?.replyCount ?? 0);
const pendingReplyCount = computed(() => props.item.comment.status?.pendingReplyCount ?? 0);

const repliesExpanded = shallowRef(pendingReplyCount.value > 0);
const openMenuKey = shallowRef<string | null>(null);
const busyActionKey = shallowRef<string | null>(null);

const replyDraft = shallowRef("");
const replyPrivate = shallowRef(false);
const submittingReply = shallowRef(false);
const replyEditorKey = shallowRef(0);
const replyEditorRef = shallowRef<InstanceType<typeof MomentCommentEditor> | null>(null);

const editState = ref<InlineEditState | null>(null);
const loadingEditKey = shallowRef<string | null>(null);
const savingEdit = shallowRef(false);
let editRequestToken = 0;

const isReplyingHere = computed(() => props.activeReplyTarget?.commentName === commentName.value);
const isReplyRichTextEditor = computed(
  () => selectCommentEditorProvider(editorProvider.value).isCustom
);
const canSubmitReply = computed(
  () =>
    !submittingReply.value &&
    hasMeaningfulCommentContent(replyDraft.value, { isRichText: isReplyRichTextEditor.value })
);
const canSaveEdit = computed(() => {
  if (!editState.value || savingEdit.value) {
    return false;
  }
  if (editState.value.text === editState.value.initialRaw) {
    return false;
  }
  const isRichText = selectCommentEditorProvider(
    editorProvider.value,
    editState.value.initialRaw
  ).isCustom;
  return hasMeaningfulCommentContent(editState.value.text, { isRichText });
});

watch(pendingReplyCount, (nextCount, prevCount) => {
  if (nextCount > 0 && prevCount === 0) {
    repliesExpanded.value = true;
  }
});

watch(
  [isReplyingHere, () => props.activeReplyTarget],
  async ([active], [prevActive]) => {
    if (!active) {
      replyDraft.value = "";
      replyPrivate.value = false;
      replyEditorKey.value += 1;
      return;
    }
    if (editState.value) {
      handleCancelEdit();
    }
    if (replyCount.value > 0) {
      repliesExpanded.value = true;
    }
    if (prevActive) {
      await nextTick();
      replyEditorRef.value?.focus();
    }
  }
);

const {
  data: repliesData,
  isLoading: isRepliesLoading,
  refetch: refetchReplies,
} = useQuery<ListedReply[]>({
  queryKey: ["plugin:moments:inline-replies", toRef(props, "momentName"), commentName],
  enabled: computed(() => repliesExpanded.value && (replyCount.value > 0 || isReplyingHere.value)),
  queryFn: async () => {
    const { data } = await consoleApiClient.content.reply.listReplies({
      commentName: commentName.value,
      page: 1,
      size: 100,
    });
    return data.items ?? [];
  },
  refetchOnWindowFocus: false,
});

const replies = computed(() => repliesData.value ?? []);
const visibleReplyCount = computed(() => Math.max(replyCount.value, replies.value.length));
const hasThreadRail = computed(
  () => isReplyingHere.value || (repliesExpanded.value && visibleReplyCount.value > 0)
);

function resolveTime(creationTime?: string | null, fallback?: string | null): string {
  const value = creationTime || fallback;
  return value ? utils.date.timeAgo(value) || "" : "";
}

function resolveFullTime(creationTime?: string | null, fallback?: string | null): string {
  const value = creationTime || fallback;
  return value ? utils.date.format(value) : "";
}

function resolveQuotedAuthorName(reply: ListedReply): string | undefined {
  const quoted = findQuotedReply(reply, replies.value);
  if (!quoted) {
    return undefined;
  }
  return resolveCommentAuthorName(quoted.owner, quoted.reply.spec.owner);
}

function notifyChanged() {
  if (repliesExpanded.value) {
    refetchReplies();
  } else {
    queryClient.invalidateQueries({
      queryKey: ["plugin:moments:inline-replies", props.momentName, commentName.value],
    });
  }
  emit("changed");
}

function handleRequestReply(quoteReply?: ListedReply) {
  handleCancelEdit();
  const quoteAuthorName = quoteReply
    ? resolveCommentAuthorName(quoteReply.owner, quoteReply.reply.spec.owner)
    : resolveCommentAuthorName(props.item.owner, props.item.comment.spec.owner);
  emit("open-reply", {
    commentName: commentName.value,
    quoteReplyName: quoteReply?.reply.metadata.name,
    quoteAuthorName,
  });
}

async function handlePatchComment(
  actionKey: string,
  patches: Array<{ op: "add"; path: string; value: unknown }>,
  successText: string
) {
  if (busyActionKey.value === actionKey) {
    return;
  }
  busyActionKey.value = actionKey;
  try {
    await coreApiClient.content.comment.patchComment({
      name: commentName.value,
      jsonPatchInner: patches,
    });
    Toast.success(successText);
    notifyChanged();
  } catch (error) {
    console.error("Failed to update comment", error);
  } finally {
    busyActionKey.value = null;
  }
}

async function handleApproveComment() {
  await handlePatchComment(
    `approve-comment:${commentName.value}`,
    [
      { op: "add", path: "/spec/approved", value: true },
      { op: "add", path: "/spec/approvedTime", value: new Date().toISOString() },
    ],
    "评论已审核通过"
  );
}

async function handleCancelApproveComment() {
  await handlePatchComment(
    `unapprove-comment:${commentName.value}`,
    [
      { op: "add", path: "/spec/approved", value: false },
      { op: "add", path: "/spec/approvedTime", value: "" },
    ],
    "已撤回审核状态"
  );
}

async function handleToggleCommentHidden() {
  const nextHidden = !isCommentPrivate.value;
  await handlePatchComment(
    `hidden-comment:${commentName.value}`,
    [{ op: "add", path: "/spec/hidden", value: nextHidden }],
    nextHidden ? "评论已设为私密" : "评论已设为公开"
  );
}

async function handleToggleCommentTop() {
  const nextTop = !isCommentPinned.value;
  await handlePatchComment(
    `top-comment:${commentName.value}`,
    [{ op: "add", path: "/spec/top", value: nextTop }],
    nextTop ? "已置顶该评论" : "已取消置顶"
  );
}

function handleDeleteComment() {
  Dialog.warning({
    title: "确定要删除这条评论吗？",
    description: "删除后将无法恢复，该评论下的所有回复也会被一并删除。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await coreApiClient.content.comment.deleteComment({ name: commentName.value });
        Toast.success("评论已删除");
        if (isReplyingHere.value) {
          emit("close-reply");
        }
        notifyChanged();
      } catch (error) {
        console.error("Failed to delete comment", error);
      }
    },
  });
}

async function handlePatchReply(
  reply: ListedReply,
  actionKey: string,
  patches: Array<{ op: "add"; path: string; value: unknown }>,
  successText: string
) {
  const replyName = reply.reply.metadata.name;
  if (!replyName || busyActionKey.value === actionKey) {
    return;
  }
  busyActionKey.value = actionKey;
  try {
    await coreApiClient.content.reply.patchReply({
      name: replyName,
      jsonPatchInner: patches,
    });
    Toast.success(successText);
    notifyChanged();
  } catch (error) {
    console.error("Failed to update reply", error);
  } finally {
    busyActionKey.value = null;
  }
}

async function handleApproveReply(reply: ListedReply) {
  await handlePatchReply(
    reply,
    `approve-reply:${reply.reply.metadata.name}`,
    [
      { op: "add", path: "/spec/approved", value: true },
      { op: "add", path: "/spec/approvedTime", value: new Date().toISOString() },
    ],
    "回复已审核通过"
  );
}

async function handleCancelApproveReply(reply: ListedReply) {
  await handlePatchReply(
    reply,
    `unapprove-reply:${reply.reply.metadata.name}`,
    [
      { op: "add", path: "/spec/approved", value: false },
      { op: "add", path: "/spec/approvedTime", value: "" },
    ],
    "已撤回回复审核"
  );
}

async function handleToggleReplyHidden(reply: ListedReply) {
  const nextHidden = !reply.reply.spec.hidden;
  await handlePatchReply(
    reply,
    `hidden-reply:${reply.reply.metadata.name}`,
    [{ op: "add", path: "/spec/hidden", value: nextHidden }],
    nextHidden ? "回复已设为私密" : "回复已设为公开"
  );
}

function handleDeleteReply(reply: ListedReply) {
  const replyName = reply.reply.metadata.name;
  if (!replyName) {
    return;
  }
  Dialog.warning({
    title: "确定要删除这条回复吗？",
    description: "删除后将无法恢复。",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await coreApiClient.content.reply.deleteReply({ name: replyName });
        Toast.success("回复已删除");
        notifyChanged();
      } catch (error) {
        console.error("Failed to delete reply", error);
      }
    },
  });
}

function handleCancelEdit() {
  editRequestToken += 1;
  editState.value = null;
}

async function handleStartEdit(kind: "comment" | "reply", name: string) {
  const key = `${kind}:${name}`;
  if (loadingEditKey.value === key) {
    return;
  }
  if (isReplyingHere.value) {
    emit("close-reply");
  }
  const requestToken = ++editRequestToken;
  loadingEditKey.value = key;
  try {
    const response =
      kind === "comment"
        ? await coreApiClient.content.comment.getComment({ name })
        : await coreApiClient.content.reply.getReply({ name });
    if (requestToken !== editRequestToken) {
      return;
    }
    const latest = response.data;
    if (latest.metadata.deletionTimestamp) {
      Toast.warning("该内容正在删除中，无法编辑");
      return;
    }
    const version = latest.metadata.version;
    if (version === undefined || version === null) {
      Toast.error("无法获取最新版本，请刷新后重试");
      return;
    }
    const raw = latest.spec.raw ?? "";
    editState.value = {
      kind,
      name,
      version,
      initialRaw: raw,
      text: raw,
    };
  } catch (error) {
    if (requestToken !== editRequestToken) {
      return;
    }
    console.error("Failed to load content for inline edit", error);
    Toast.error("加载内容失败，请重试");
  } finally {
    if (loadingEditKey.value === key) {
      loadingEditKey.value = null;
    }
  }
}

function handleEditEditorUpdate(value: { content: string; characterCount: number }) {
  if (!editState.value) {
    return;
  }
  editState.value.text = value.content;
}

async function handleSaveEdit() {
  const current = editState.value;
  if (!current || !canSaveEdit.value) {
    return;
  }
  savingEdit.value = true;
  try {
    const request = {
      name: current.name,
      commentContentRequest: {
        raw: current.text,
        content: current.text,
        version: current.version,
      },
    };
    if (current.kind === "comment") {
      await consoleApiClient.content.comment.updateCommentContent(request);
    } else {
      await consoleApiClient.content.reply.updateReplyContent(request);
    }
    Toast.success("内容已更新");
    handleCancelEdit();
    notifyChanged();
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 409) {
      Toast.error("内容已被其他操作更新，请刷新后重新编辑");
    } else {
      Toast.error("保存失败，请重试");
    }
  } finally {
    savingEdit.value = false;
  }
}

function handleReplyEditorUpdate(value: { content: string; characterCount: number }) {
  replyDraft.value = value.content;
}

async function handleSubmitReply() {
  if (!canSubmitReply.value || !props.activeReplyTarget) {
    return;
  }
  const content = replyDraft.value.trim();
  submittingReply.value = true;
  try {
    await consoleApiClient.content.comment.createReply({
      name: commentName.value,
      replyRequest: {
        raw: content,
        content,
        allowNotification: true,
        hidden: replyPrivate.value,
        quoteReply: props.activeReplyTarget.quoteReplyName || undefined,
      },
    });
    Toast.success("回复已发送");
    replyDraft.value = "";
    replyPrivate.value = false;
    replyEditorKey.value += 1;
    repliesExpanded.value = true;
    emit("close-reply");
    notifyChanged();
  } catch (error) {
    console.error("Failed to create reply", error);
  } finally {
    submittingReply.value = false;
  }
}

function isEditingTarget(kind: "comment" | "reply", name: string): boolean {
  if (!editState.value) {
    return false;
  }
  return editState.value.kind === kind && editState.value.name === name;
}

function setMenuOpen(key: string, open: boolean) {
  if (open) {
    openMenuKey.value = key;
  } else if (openMenuKey.value === key) {
    openMenuKey.value = null;
  }
}

function isCommentMenuOpen(): boolean {
  return openMenuKey.value === `comment:${commentName.value}`;
}

function isReplyMenuOpen(replyName?: string): boolean {
  if (!replyName) {
    return false;
  }
  return openMenuKey.value === `reply:${replyName}`;
}
</script>

<template>
  <li
    class=":uno: moment-comment-thread px-4 py-2.5"
    :class="{ ':uno: moment-comment-thread--pending': isCommentPending }"
  >
    <div class=":uno: moment-comment-node gap-2.5 grid grid-cols-[1.625rem_minmax(0,1fr)]">
      <!-- Left Avatar + Continuous Thread Guide Rail -->
      <div class=":uno: flex flex-col items-center">
        <VAvatar
          :src="item.owner?.avatar"
          :alt="resolveCommentAuthorName(item.owner, item.comment.spec.owner)"
          size="xs"
          circle
          class=":uno: mt-0.5 shrink-0"
        />
        <div
          v-if="hasThreadRail"
          class=":uno: mt-1.5 rounded-full bg-border flex-1 min-h-3 w-[1.5px]"
          aria-hidden="true"
        ></div>
      </div>

      <!-- Right Aligned Content Column -->
      <div class=":uno: min-w-0">
        <div class=":uno: moment-comment-primary">
          <div class=":uno: flex gap-2 min-h-6 items-center justify-between">
            <div class=":uno: flex flex-wrap gap-x-1.5 gap-y-0.5 min-w-0 items-center">
              <MomentCommentAuthor
                :owner="item.owner"
                :spec-owner="item.comment.spec.owner"
                :moment-owner-name="momentOwnerName"
                :ip-address="item.comment.spec.ipAddress"
                :user-agent="item.comment.spec.userAgent"
              />
              <span
                v-if="isCommentPinned"
                class=":uno: text-[11px] text-primary-strong leading-tight font-medium px-1.5 py-0.5 rounded-full bg-primary-soft shrink-0"
              >
                置顶
              </span>
              <span
                v-if="isCommentPrivate"
                class=":uno: text-[11px] text-foreground-secondary leading-tight font-medium px-1.5 py-0.5 border border-border rounded-full bg-surface-muted inline-flex shrink-0 gap-0.5 items-center"
              >
                <MingcuteLockLine class=":uno: size-2.5" />
                私密
              </span>
              <span
                v-if="isCommentPending"
                class=":uno: text-[11px] text-warning-strong leading-tight font-medium px-1.5 py-0.5 border border-warning/30 rounded-full bg-warning-soft shrink-0"
              >
                待审核
              </span>
              <span
                class=":uno: text-control-xs text-foreground-muted"
                :title="
                  resolveFullTime(
                    item.comment.spec.creationTime,
                    item.comment.metadata.creationTimestamp
                  )
                "
              >
                {{
                  resolveTime(
                    item.comment.spec.creationTime,
                    item.comment.metadata.creationTimestamp
                  )
                }}
              </span>
            </div>

            <div
              v-if="canManage"
              class=":uno: moment-comment-actions flex shrink-0 gap-1 items-center"
              :class="{
                ':uno: moment-comment-actions--visible': isCommentPending || isCommentMenuOpen(),
              }"
            >
              <VButton
                v-if="isCommentPending"
                size="xs"
                color="primary"
                variant="soft"
                :loading="busyActionKey === `approve-comment:${commentName}`"
                @click="handleApproveComment"
              >
                <template #icon>
                  <IconCheck />
                </template>
                通过
              </VButton>
              <VButton size="xs" variant="ghost" @click="handleRequestReply()">
                <template #icon>
                  <IconReplyLine />
                </template>
                回复
              </VButton>
              <VDropdown
                placement="bottom-end"
                @show="setMenuOpen(`comment:${commentName}`, true)"
                @hide="setMenuOpen(`comment:${commentName}`, false)"
              >
                <VButton size="xs" variant="ghost" shape="circle" label="更多评论操作">
                  <template #icon>
                    <IconMore />
                  </template>
                </VButton>
                <template #popper>
                  <VDropdownItem v-if="isCommentPending" @click="handleApproveComment">
                    审核通过
                  </VDropdownItem>
                  <VDropdownItem v-else @click="handleCancelApproveComment">撤回审核</VDropdownItem>
                  <VDropdownItem @click="handleStartEdit('comment', commentName)">
                    编辑
                  </VDropdownItem>
                  <VDropdownItem @click="handleToggleCommentHidden">
                    {{ isCommentPrivate ? "设为公开" : "设为私密" }}
                  </VDropdownItem>
                  <VDropdownItem @click="handleToggleCommentTop">
                    {{ isCommentPinned ? "取消置顶" : "置顶评论" }}
                  </VDropdownItem>
                  <VDropdownDivider />
                  <VDropdownItem type="danger" @click="handleDeleteComment">删除评论</VDropdownItem>
                </template>
              </VDropdown>
            </div>
          </div>

          <!-- Inline Editor for Comment -->
          <div
            v-if="isEditingTarget('comment', commentName) && editState"
            class=":uno: mt-1.5 space-y-2"
          >
            <MomentCommentEditor
              :key="`comment:${editState.name}:${editState.version}`"
              :initial-content="editState.initialRaw"
              :auto-focus="true"
              :disabled="savingEdit"
              @update="handleEditEditorUpdate"
              @submit="handleSaveEdit"
              @cancel="handleCancelEdit"
            />
            <div class=":uno: flex items-center justify-between">
              <span class=":uno: text-control-xs text-foreground-muted">⌘/Ctrl + Enter 保存</span>
              <div class=":uno: flex gap-1.5 items-center">
                <VButton
                  size="xs"
                  variant="ghost"
                  :disabled="savingEdit"
                  @click="handleCancelEdit"
                >
                  取消
                </VButton>
                <VButton
                  size="xs"
                  color="primary"
                  :loading="savingEdit"
                  :disabled="!canSaveEdit"
                  @click="handleSaveEdit"
                >
                  保存
                </VButton>
              </div>
            </div>
          </div>

          <!-- Comment Body -->
          <MomentCommentContent
            v-else
            class=":uno: mt-1"
            :content="resolveCommentDisplayContent(item.comment.spec)"
          />
        </div>

        <!-- Replies Toggle Strip -->
        <div v-if="visibleReplyCount > 0" class=":uno: mt-1 flex items-center">
          <button
            type="button"
            class=":uno: text-control-xs text-foreground-muted px-1 py-0.5 border-0 rounded-sm bg-transparent inline-flex gap-1 cursor-pointer transition-colors items-center hover:text-foreground -ml-1 hover:bg-surface-hover"
            @click="repliesExpanded = !repliesExpanded"
          >
            <IconArrowDownLine v-if="repliesExpanded" class=":uno: size-3.5" />
            <IconArrowRight v-else class=":uno: size-3.5" />
            <span>
              {{
                repliesExpanded
                  ? `收起 ${visibleReplyCount} 条回复`
                  : `展开 ${visibleReplyCount} 条回复`
              }}
            </span>
            <span v-if="pendingReplyCount > 0" class=":uno: text-warning-strong font-medium">
              · {{ pendingReplyCount }} 待审
            </span>
          </button>
        </div>

        <!-- Nested Replies Thread -->
        <div v-if="repliesExpanded && visibleReplyCount > 0" class=":uno: mt-2 space-y-2">
          <VLoading v-if="isRepliesLoading && replies.length === 0" />
          <div
            v-for="reply in replies"
            :key="reply.reply.metadata.name"
            class=":uno: moment-comment-reply px-1.5 py-1 rounded-sm gap-2 grid grid-cols-[1.375rem_minmax(0,1fr)] transition-colors -mx-1.5"
            :class="{
              ':uno: moment-comment-reply--pending': !reply.reply.spec.approved,
            }"
          >
            <VAvatar
              :src="reply.owner?.avatar"
              :alt="resolveCommentAuthorName(reply.owner, reply.reply.spec.owner)"
              size="xs"
              circle
              class=":uno: mt-0.5 shrink-0 !size-5.5"
            />
            <div class=":uno: min-w-0">
              <div class=":uno: flex gap-2 min-h-5.5 items-center justify-between">
                <div class=":uno: flex flex-wrap gap-x-1.5 gap-y-0.5 min-w-0 items-center">
                  <MomentCommentAuthor
                    :owner="reply.owner"
                    :spec-owner="reply.reply.spec.owner"
                    :moment-owner-name="momentOwnerName"
                    :ip-address="reply.reply.spec.ipAddress"
                    :user-agent="reply.reply.spec.userAgent"
                  />
                  <span
                    v-if="reply.reply.spec.hidden || isCommentPrivate"
                    class=":uno: text-[11px] text-foreground-secondary leading-tight font-medium px-1.5 py-0.5 border border-border rounded-full bg-surface-muted inline-flex shrink-0 gap-0.5 items-center"
                  >
                    <MingcuteLockLine class=":uno: size-2.5" />
                    私密
                  </span>
                  <span
                    v-if="!reply.reply.spec.approved"
                    class=":uno: text-[11px] text-warning-strong leading-tight font-medium px-1.5 py-0.5 border border-warning/30 rounded-full bg-warning-soft shrink-0"
                  >
                    待审核
                  </span>
                  <span
                    class=":uno: text-control-xs text-foreground-muted"
                    :title="
                      resolveFullTime(
                        reply.reply.spec.creationTime,
                        reply.reply.metadata.creationTimestamp
                      )
                    "
                  >
                    {{
                      resolveTime(
                        reply.reply.spec.creationTime,
                        reply.reply.metadata.creationTimestamp
                      )
                    }}
                  </span>
                </div>

                <div
                  v-if="canManage"
                  class=":uno: moment-comment-actions flex shrink-0 gap-1 items-center"
                  :class="{
                    ':uno: moment-comment-actions--visible':
                      !reply.reply.spec.approved || isReplyMenuOpen(reply.reply.metadata.name),
                  }"
                >
                  <VButton
                    v-if="!reply.reply.spec.approved"
                    size="xs"
                    color="primary"
                    variant="soft"
                    :loading="busyActionKey === `approve-reply:${reply.reply.metadata.name}`"
                    @click="handleApproveReply(reply)"
                  >
                    <template #icon>
                      <IconCheck />
                    </template>
                    通过
                  </VButton>
                  <VButton size="xs" variant="ghost" @click="handleRequestReply(reply)">
                    <template #icon>
                      <IconReplyLine />
                    </template>
                    回复
                  </VButton>
                  <VDropdown
                    placement="bottom-end"
                    @show="setMenuOpen(`reply:${reply.reply.metadata.name}`, true)"
                    @hide="setMenuOpen(`reply:${reply.reply.metadata.name}`, false)"
                  >
                    <VButton size="xs" variant="ghost" shape="circle" label="更多回复操作">
                      <template #icon>
                        <IconMore />
                      </template>
                    </VButton>
                    <template #popper>
                      <VDropdownItem
                        v-if="!reply.reply.spec.approved"
                        @click="handleApproveReply(reply)"
                      >
                        审核通过
                      </VDropdownItem>
                      <VDropdownItem v-else @click="handleCancelApproveReply(reply)">
                        撤回审核
                      </VDropdownItem>
                      <VDropdownItem @click="handleStartEdit('reply', reply.reply.metadata.name)">
                        编辑
                      </VDropdownItem>
                      <VDropdownItem @click="handleToggleReplyHidden(reply)">
                        {{ reply.reply.spec.hidden ? "设为公开" : "设为私密" }}
                      </VDropdownItem>
                      <VDropdownDivider />
                      <VDropdownItem type="danger" @click="handleDeleteReply(reply)">
                        删除回复
                      </VDropdownItem>
                    </template>
                  </VDropdown>
                </div>
              </div>

              <!-- Inline Editor for Reply -->
              <div
                v-if="isEditingTarget('reply', reply.reply.metadata.name) && editState"
                class=":uno: mt-1.5 space-y-2"
              >
                <MomentCommentEditor
                  :key="`reply:${editState.name}:${editState.version}`"
                  :initial-content="editState.initialRaw"
                  :auto-focus="true"
                  :disabled="savingEdit"
                  @update="handleEditEditorUpdate"
                  @submit="handleSaveEdit"
                  @cancel="handleCancelEdit"
                />
                <div class=":uno: flex items-center justify-between">
                  <span class=":uno: text-control-xs text-foreground-muted">
                    ⌘/Ctrl + Enter 保存
                  </span>
                  <div class=":uno: flex gap-1.5 items-center">
                    <VButton
                      size="xs"
                      variant="ghost"
                      :disabled="savingEdit"
                      @click="handleCancelEdit"
                    >
                      取消
                    </VButton>
                    <VButton
                      size="xs"
                      color="primary"
                      :loading="savingEdit"
                      :disabled="!canSaveEdit"
                      @click="handleSaveEdit"
                    >
                      保存
                    </VButton>
                  </div>
                </div>
              </div>

              <!-- Reply Body -->
              <div v-else class=":uno: mt-1 space-y-1">
                <div v-if="resolveQuotedAuthorName(reply)">
                  <span
                    class=":uno: text-control-xs text-foreground-muted font-medium px-1.5 py-0.5 rounded-sm bg-surface-muted inline-flex gap-1 items-center"
                  >
                    <IconReplyLine class=":uno: size-3" />
                    <span>{{ resolveQuotedAuthorName(reply) }}</span>
                  </span>
                </div>
                <MomentCommentContent :content="resolveCommentDisplayContent(reply.reply.spec)" />
              </div>
            </div>
          </div>
        </div>

        <!-- In-Place Inline Reply Composer -->
        <div v-if="isReplyingHere && canManage" class=":uno: mt-2 space-y-2">
          <div
            v-if="activeReplyTarget?.quoteAuthorName"
            class=":uno: text-control-xs text-foreground-muted flex gap-1 items-center"
          >
            <IconReplyLine class=":uno: size-3.5" />
            <span>回复 {{ activeReplyTarget.quoteAuthorName }}</span>
          </div>
          <MomentCommentEditor
            ref="replyEditorRef"
            :key="replyEditorKey"
            :auto-focus="true"
            :disabled="submittingReply"
            :placeholder="`回复 ${activeReplyTarget?.quoteAuthorName || ''}…（⌘/Ctrl + Enter 发送）`"
            @update="handleReplyEditorUpdate"
            @submit="handleSubmitReply"
            @cancel="emit('close-reply')"
          />
          <div class=":uno: flex flex-wrap gap-2 items-center justify-between">
            <button
              type="button"
              class=":uno: text-control-xs px-2 py-1 border rounded-sm inline-flex gap-1 cursor-pointer transition-colors items-center"
              :class="
                replyPrivate
                  ? ':uno: text-foreground font-medium border-border-strong bg-surface-muted'
                  : ':uno: text-foreground-muted border-transparent bg-transparent hover:text-foreground hover:bg-surface-hover'
              "
              @click="replyPrivate = !replyPrivate"
            >
              <MingcuteLockLine class=":uno: size-3" />
              <span>{{ replyPrivate ? "仅双方可见（私密）" : "公开回复" }}</span>
            </button>
            <div class=":uno: flex gap-1.5 items-center">
              <VButton
                size="xs"
                variant="ghost"
                :disabled="submittingReply"
                @click="emit('close-reply')"
              >
                取消
              </VButton>
              <VButton
                size="xs"
                color="primary"
                :disabled="!canSubmitReply"
                :loading="submittingReply"
                @click="handleSubmitReply"
              >
                <template #icon>
                  <IconSendPlaneFill />
                </template>
                发送回复
              </VButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  </li>
</template>
