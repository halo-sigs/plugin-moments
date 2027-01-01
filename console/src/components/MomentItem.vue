<script lang="ts" setup>
import { momentsCoreApiClient } from "@/api";
import type { ListedMoment, Moment } from "@/api/generated";
import {
  Dialog,
  IconCheck,
  IconEyeOff,
  IconLink,
  IconMore,
  Toast,
  VAvatar,
  VButton,
  VCard,
  VDropdown,
  VDropdownDivider,
  VDropdownItem,
  VStatusDot,
  VTag,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { computed, ref, shallowRef } from "vue";
import MingcuteEdit2Line from "~icons/mingcute/edit-2-line";
import MomentEdit from "./MomentEdit.vue";
import MomentInlineComments from "./MomentInlineComments.vue";
import MomentPreview from "./MomentPreview.vue";

const props = withDefaults(
  defineProps<{
    listedMoment: ListedMoment;
    editing?: boolean;
    selectable?: boolean;
    selected?: boolean;
  }>(),
  {
    editing: false,
    selectable: false,
    selected: false,
  }
);

const emit = defineEmits<{
  (event: "save", moment: Moment): void;
  (event: "update", moment: Moment): void;
  (event: "remove"): void;
  (event: "toggle-select", name: string): void;
  (event: "expand-comments-drawer", payload: { momentName: string; subjectRefKey: string }): void;
}>();

const queryClient = useQueryClient();

const editing = ref(props.editing);
const moreMenuOpen = shallowRef(false);
const commentsExpanded = ref(false);
const approving = ref(false);
const togglingVisible = ref(false);
const togglingPinned = ref(false);

const owner = computed(() => props.listedMoment?.owner);
const momentName = computed(() => props.listedMoment.moment.metadata.name);
const isPrivate = computed(() => props.listedMoment.moment.spec.visible === "PRIVATE");
const isPinned = computed(() => props.listedMoment.moment.spec.pinned === true);
const isPending = computed(() => props.listedMoment.moment.spec.approved === false);
const commentSubjectRefKey = computed(() => `moment.halo.run/Moment/${momentName.value}`);
const canManage = computed(() => utils.permission.has(["plugin:moments:manage"]));

const invalidateQueries = () => {
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:summary"] });
  queryClient.invalidateQueries({ queryKey: ["moments-tags"] });
};

const deleteMoment = () => {
  Dialog.warning({
    title: "确定要删除该瞬间吗？",
    description: "该操作不可逆",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await momentsCoreApiClient.moment.deleteMoment({
          name: momentName.value,
        });

        Toast.success("删除成功");
        invalidateQueries();
        emit("remove");
      } catch (error) {
        console.error("Failed to delete moment", error);
      }
    },
  });
};

const onUpdated = () => {
  editing.value = false;
};

const handleApproved = async () => {
  if (approving.value) {
    return;
  }
  approving.value = true;
  try {
    await momentsCoreApiClient.moment.patchMoment({
      name: momentName.value,
      jsonPatchInner: [
        {
          op: "add",
          path: "/spec/approved",
          value: true,
        },
      ],
    });
    Toast.success("已审核通过");
    invalidateQueries();
  } catch (error) {
    console.error("Failed to approve moment", error);
  } finally {
    approving.value = false;
  }
};

const handleToggleVisible = async () => {
  if (togglingVisible.value) {
    return;
  }
  togglingVisible.value = true;
  const nextVisible = isPrivate.value ? "PUBLIC" : "PRIVATE";
  try {
    await momentsCoreApiClient.moment.patchMoment({
      name: momentName.value,
      jsonPatchInner: [
        {
          op: "add",
          path: "/spec/visible",
          value: nextVisible,
        },
      ],
    });
    Toast.success(nextVisible === "PUBLIC" ? "已设为公开可见" : "已设为私有访问");
    invalidateQueries();
  } catch (error) {
    console.error("Failed to update moment visibility", error);
  } finally {
    togglingVisible.value = false;
  }
};

const handleTogglePinned = async () => {
  if (togglingPinned.value) {
    return;
  }
  togglingPinned.value = true;
  const pinned = !isPinned.value;
  try {
    await momentsCoreApiClient.moment.patchMoment({
      name: momentName.value,
      jsonPatchInner: [{ op: "add", path: "/spec/pinned", value: pinned }],
    });
    Toast.success(pinned ? "已置顶该瞬间" : "已取消置顶");
    await queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
  } catch (error) {
    console.error("Failed to update moment pin", error);
  } finally {
    togglingPinned.value = false;
  }
};

const handleCopyLink = async () => {
  const permalink = props.listedMoment.moment.status?.permalink || `/moments/${momentName.value}`;
  const fullUrl = new URL(permalink, window.location.origin).toString();
  try {
    await navigator.clipboard.writeText(fullUrl);
    Toast.success("已复制前台链接");
  } catch {
    Toast.info(`前台链接：${permalink}`);
  }
};

const handleExpandCommentsDrawer = () => {
  emit("expand-comments-drawer", {
    momentName: momentName.value,
    subjectRefKey: commentSubjectRefKey.value,
  });
};
</script>

<template>
  <VCard
    flush
    hoverable
    overflow="visible"
    class=":uno: preview group transition-colors"
    :class="selected ? ':uno: !border-primary bg-primary-soft/20' : ''"
  >
    <div class=":uno: px-4 py-3">
      <div class=":uno: flex gap-3 items-start justify-between">
        <div class=":uno: flex gap-2.5 min-w-0 items-center">
          <input
            v-if="selectable && canManage"
            type="checkbox"
            :checked="selected"
            aria-label="选择此瞬间"
            class=":uno: accent-primary shrink-0 size-4 cursor-pointer"
            @change="emit('toggle-select', momentName)"
          />
          <VAvatar
            :alt="owner?.displayName"
            :src="owner?.avatar"
            size="sm"
            circle
            class=":uno: shrink-0"
          />
          <div class=":uno: min-w-0">
            <div class=":uno: flex flex-wrap gap-2 items-center">
              <span class=":uno: text-control-md text-foreground font-semibold truncate">
                {{ owner?.displayName }}
              </span>
              <VTag v-if="isPinned" size="sm" color="primary" variant="soft">置顶</VTag>
              <VTag v-if="editing" size="sm" color="primary" variant="soft">编辑中</VTag>
            </div>
            <div
              class=":uno: text-control-xs text-foreground-muted flex flex-wrap gap-x-2 gap-y-0.5 items-center"
            >
              <span
                v-tooltip="{
                  content: utils.date.format(listedMoment?.moment.spec.releaseTime),
                }"
                class=":uno: cursor-default"
              >
                {{ utils.date.timeAgo(listedMoment?.moment.spec.releaseTime) }}
              </span>
              <VStatusDot v-if="isPending" color="warning" text="待审核" />
              <VTag v-if="isPrivate" size="sm" variant="soft">
                <template #leftIcon>
                  <IconEyeOff />
                </template>
                私有
              </VTag>
            </div>
          </div>
        </div>

        <div class=":uno: flex shrink-0 gap-0.5 items-center">
          <VButton
            v-if="isPending && canManage"
            size="xs"
            color="primary"
            variant="soft"
            :loading="approving"
            @click="handleApproved"
          >
            <template #icon>
              <IconCheck />
            </template>
            通过
          </VButton>
          <div
            class=":uno: moment-item-actions flex shrink-0 gap-0.5 items-center"
            :class="editing || moreMenuOpen ? ':uno: moment-item-actions--visible' : ''"
          >
            <VButton
              v-if="canManage"
              size="xs"
              :variant="editing ? 'soft' : 'ghost'"
              :color="editing ? 'primary' : 'neutral'"
              shape="circle"
              :label="editing ? '收起编辑' : '编辑（也可双击正文）'"
              @click="editing = !editing"
            >
              <template #icon>
                <MingcuteEdit2Line />
              </template>
            </VButton>
            <VButton
              size="xs"
              variant="ghost"
              shape="circle"
              label="复制前台链接"
              @click="handleCopyLink"
            >
              <template #icon>
                <IconLink />
              </template>
            </VButton>
            <VDropdown
              v-permission="['plugin:moments:manage']"
              placement="bottom-end"
              @show="moreMenuOpen = true"
              @hide="moreMenuOpen = false"
            >
              <VButton size="xs" variant="ghost" shape="circle" label="更多操作">
                <template #icon>
                  <IconMore />
                </template>
              </VButton>
              <template #popper>
                <VDropdownItem v-if="isPending" @click="handleApproved">审核通过</VDropdownItem>
                <VDropdownItem @click="editing = true">编辑</VDropdownItem>
                <VDropdownItem @click="handleTogglePinned">
                  {{ isPinned ? "取消置顶" : "置顶瞬间" }}
                </VDropdownItem>
                <VDropdownItem @click="handleToggleVisible">
                  {{ isPrivate ? "设为公开可见" : "设为私有访问" }}
                </VDropdownItem>
                <VDropdownItem @click="handleCopyLink">复制前台链接</VDropdownItem>
                <VDropdownDivider />
                <VDropdownItem type="danger" @click="deleteMoment">删除</VDropdownItem>
              </template>
            </VDropdown>
          </div>
        </div>
      </div>

      <div class=":uno: mt-3">
        <MomentEdit
          v-if="editing"
          :moment="listedMoment.moment"
          autofocus="end"
          @update="onUpdated"
          @cancel="editing = false"
        />
        <MomentPreview
          v-else
          :uc="false"
          :moment="listedMoment"
          :comments-open="commentsExpanded"
          @switch-edit-mode="canManage && (editing = true)"
          @toggle-comments="commentsExpanded = !commentsExpanded"
        />
      </div>

      <div
        v-if="editing"
        class=":uno: text-control-xs text-foreground-muted mt-2.5 flex items-center justify-between"
      >
        <VButton
          size="xs"
          :variant="commentsExpanded ? 'soft' : 'ghost'"
          :color="commentsExpanded ? 'primary' : 'neutral'"
          @click="commentsExpanded = !commentsExpanded"
        >
          {{
            commentsExpanded
              ? "收起下方评论"
              : `展开评论（${listedMoment.stats?.totalComment || 0}）`
          }}
        </VButton>
      </div>
    </div>

    <MomentInlineComments
      v-if="commentsExpanded"
      :moment-name="momentName"
      :moment-owner-name="listedMoment.moment.spec.owner"
      :subject-ref-key="commentSubjectRefKey"
      @close="commentsExpanded = false"
      @expand-drawer="handleExpandCommentsDrawer"
    />
  </VCard>
</template>
