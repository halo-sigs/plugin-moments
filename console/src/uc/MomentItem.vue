<script lang="ts" setup>
import { momentsUcApiClient } from "@/api";
import type { ListedMoment } from "@/api/generated";
import MomentPreview from "@/components/MomentPreview.vue";
import {
  Dialog,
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
  (event: "remove"): void;
  (event: "toggle-select", name: string): void;
}>();

const queryClient = useQueryClient();

const editing = ref(props.editing);
const moreMenuOpen = shallowRef(false);

const owner = computed(() => props.listedMoment?.owner);
const momentName = computed(() => props.listedMoment.moment.metadata.name);
const isPrivate = computed(() => props.listedMoment.moment.spec.visible === "PRIVATE");
const isPinned = computed(() => props.listedMoment.moment.spec.pinned === true);
const isPending = computed(() => !props.listedMoment.moment.spec.approved);
const canPublish = computed(() => utils.permission.has(["uc:plugin:moments:publish"]));
const canDelete = computed(() => utils.permission.has(["uc:plugin:moments:delete"]));
const canShowPermalink = computed(() => !isPrivate.value && !isPending.value);

const deleteMoment = () => {
  Dialog.warning({
    title: "确定要删除该瞬间吗？",
    description: "该操作不可逆",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await momentsUcApiClient.moment.deleteMyMoment({
          name: momentName.value,
        });

        Toast.success("删除成功");
        queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
        queryClient.invalidateQueries({ queryKey: ["plugin:moments:uc:summary"] });
        queryClient.invalidateQueries({ queryKey: ["moments-tags"] });
        emit("remove");
      } catch (error) {
        console.error("Failed to delete moment", error);
      }
    },
  });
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

const onUpdated = () => {
  editing.value = false;
};
</script>

<template>
  <VCard
    hoverable
    overflow="visible"
    class=":uno: preview group transition-colors"
    :class="selected ? ':uno: !border-primary bg-primary-soft/20' : ''"
  >
    <div class=":uno: flex gap-3 items-start justify-between">
      <div class=":uno: flex gap-2.5 min-w-0 items-center">
        <input
          v-if="selectable && canDelete"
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
                content: utils.date.format(listedMoment.moment.spec.releaseTime),
              }"
              class=":uno: cursor-default"
            >
              {{ utils.date.timeAgo(listedMoment.moment.spec.releaseTime) }}
            </span>
            <VStatusDot
              v-if="isPending"
              v-tooltip="{ content: '正在等待管理员审核通过，审核通过后将对外展示' }"
              color="warning"
              animate
              text="审核中"
              class=":uno: cursor-default"
            />
            <VTag v-if="isPrivate" size="sm" variant="soft">
              <template #leftIcon>
                <IconEyeOff />
              </template>
              私有
            </VTag>
          </div>
        </div>
      </div>

      <div
        class=":uno: moment-item-actions flex shrink-0 gap-0.5 items-center"
        :class="editing || moreMenuOpen ? ':uno: moment-item-actions--visible' : ''"
      >
        <VButton
          v-if="canPublish"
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
          v-if="canShowPermalink"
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
        <HasPermission :permissions="['uc:plugin:moments:publish', 'uc:plugin:moments:delete']">
          <VDropdown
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
              <HasPermission :permissions="['uc:plugin:moments:publish']">
                <VDropdownItem @click="editing = true">编辑</VDropdownItem>
              </HasPermission>
              <VDropdownItem v-if="canShowPermalink" @click="handleCopyLink">
                复制前台链接
              </VDropdownItem>
              <HasPermission :permissions="['uc:plugin:moments:delete']">
                <VDropdownDivider v-if="canPublish || canShowPermalink" />
                <VDropdownItem type="danger" @click="deleteMoment">删除</VDropdownItem>
              </HasPermission>
            </template>
          </VDropdown>
        </HasPermission>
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
        uc
        :moment="listedMoment"
        @switch-edit-mode="canPublish && (editing = true)"
      />
    </div>
  </VCard>
</template>
