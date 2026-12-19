<script lang="ts" setup>
import { momentsUcApiClient } from "@/api";
import { type ListedMoment } from "@/api/generated";
import MomentPreview from "@/components/MomentPreview.vue";
import {
  Dialog,
  IconEyeOff,
  IconMore,
  Toast,
  VAvatar,
  VButton,
  VDropdown,
  VDropdownItem,
  VStatusDot,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { computed, ref } from "vue";
import MomentEdit from "./MomentEdit.vue";

const props = withDefaults(
  defineProps<{
    listedMoment: ListedMoment;
    editing?: boolean;
  }>(),
  {
    editing: false,
  }
);

const queryClient = useQueryClient();

const editing = ref(props.editing);
const owner = computed(() => props.listedMoment?.owner);

const deleteMoment = () => {
  Dialog.warning({
    title: "确定要删除该瞬间吗？",
    description: "该操作不可逆",
    confirmType: "danger",
    onConfirm: async () => {
      try {
        await momentsUcApiClient.moment.deleteMyMoment({
          name: props.listedMoment.moment.metadata.name,
        });

        Toast.success("删除成功");

        queryClient.invalidateQueries(["plugin:moments:list"]);
      } catch (error) {
        console.error("Failed to delete comment", error);
      }
    },
  });
};

const onUpdated = () => {
  editing.value = false;
};
</script>
<template>
  <div>
    <div class=":uno: preview py-6 border-t border-border bg-surface shrink relative">
      <div class=":uno: flex gap-3 items-start">
        <VAvatar
          :alt="owner?.displayName"
          :src="owner?.avatar"
          size="md"
          circle
          class=":uno: flex-none"
        ></VAvatar>
        <div class=":uno: flex-1 shrink min-w-0">
          <div class=":uno: flex items-center justify-between">
            <div class=":uno: flex items-center space-x-3">
              <div>
                <b> {{ owner?.displayName }} </b>
              </div>
              <div
                v-if="listedMoment?.moment.spec.visible == 'PRIVATE'"
                v-tooltip="{
                  content: '私有访问',
                }"
              >
                <IconEyeOff class=":uno: text-control-xs text-foreground-muted" />
              </div>
              <div>
                <VStatusDot
                  v-show="!listedMoment?.moment.spec.approved"
                  class=":uno: mr-2 cursor-default"
                  color="info"
                  animate
                  text="审核中"
                  label="请等待管理员审核通过"
                />
              </div>
            </div>
            <div class=":uno: flex items-center">
              <div class=":uno: text-control-xs text-foreground-muted mr-2 cursor-default">
                <span
                  v-tooltip="{
                    content: utils.date.format(listedMoment.moment.spec.releaseTime),
                  }"
                >
                  {{ utils.date.timeAgo(listedMoment.moment.spec.releaseTime) }}
                </span>
              </div>
              <HasPermission
                :permissions="['uc:plugin:moments:publish', 'uc:plugin:moments:delete']"
              >
                <VDropdown placement="bottom-end">
                  <VButton size="sm" variant="ghost" shape="circle" label="更多操作">
                    <template #icon>
                      <IconMore />
                    </template>
                  </VButton>
                  <template #popper>
                    <HasPermission :permissions="['uc:plugin:moments:publish']">
                      <VDropdownItem @click="editing = true"> 编辑 </VDropdownItem>
                    </HasPermission>
                    <HasPermission :permissions="['uc:plugin:moments:delete']">
                      <VDropdownItem type="danger" @click="deleteMoment"> 删除 </VDropdownItem>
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
              @update="onUpdated"
              @cancel="editing = false"
            ></MomentEdit>
            <MomentPreview v-else uc :moment="listedMoment" @switch-edit-mode="editing = true" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
