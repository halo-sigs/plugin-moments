<script setup lang="ts">
import {
  resolveCommentAuthorName,
  resolveCommentAuthorRole,
  resolveVisitorDetails,
} from "@/utils/moment-comments";
import type { CommentOwner, OwnerInfo } from "@halo-dev/api-client";
import { VPopover } from "@halo-dev/components";
import { computed } from "vue";
import LucideExternalLink from "~icons/lucide/external-link";

const props = defineProps<{
  owner?: OwnerInfo;
  specOwner?: CommentOwner;
  momentOwnerName?: string;
  ipAddress?: string;
  userAgent?: string;
}>();

const displayName = computed(() => resolveCommentAuthorName(props.owner, props.specOwner));
const role = computed(() => resolveCommentAuthorRole(props.specOwner, props.momentOwnerName));
const visitorDetails = computed(() =>
  resolveVisitorDetails(props.specOwner, props.momentOwnerName, props.ipAddress, props.userAgent)
);
</script>

<template>
  <span class=":uno: inline-flex gap-1.5 min-w-0 items-center">
    <VPopover
      placement="bottom-start"
      :arrow="false"
      content-class="!p-3 w-64"
      @open-auto-focus.prevent
    >
      <button
        type="button"
        class=":uno: text-control-xs text-foreground font-semibold p-0 border-0 bg-transparent max-w-44 cursor-pointer truncate transition-colors hover:text-primary-strong focus-visible:outline-hidden focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
        title="点击查看评论者信息"
      >
        {{ displayName }}
      </button>
      <template #content>
        <div class=":uno: text-control-xs text-foreground-secondary space-y-1.5">
          <div class=":uno: flex gap-3 items-start justify-between">
            <span class=":uno: text-foreground-muted shrink-0">身份</span>
            <span class=":uno: text-foreground font-medium text-right">
              {{ visitorDetails.roleLabel }}
            </span>
          </div>
          <div
            v-if="visitorDetails.accountLabel && visitorDetails.accountValue"
            class=":uno: flex gap-3 items-start justify-between"
          >
            <span class=":uno: text-foreground-muted shrink-0">
              {{ visitorDetails.accountLabel }}
            </span>
            <span class=":uno: text-right break-all">
              {{ visitorDetails.accountValue }}
            </span>
          </div>
          <div v-if="visitorDetails.website" class=":uno: flex gap-3 items-start justify-between">
            <span class=":uno: text-foreground-muted shrink-0">主页</span>
            <a
              v-if="visitorDetails.websiteSafe"
              :href="visitorDetails.website"
              target="_blank"
              rel="noopener noreferrer"
              class=":uno: text-primary-strong text-right inline-flex gap-1 break-all items-center hover:underline"
            >
              <span>{{ visitorDetails.website }}</span>
              <LucideExternalLink class=":uno: shrink-0 size-3" />
            </a>
            <span v-else class=":uno: text-right break-all">{{ visitorDetails.website }}</span>
          </div>
          <div v-if="visitorDetails.ipAddress" class=":uno: flex gap-3 items-start justify-between">
            <span class=":uno: text-foreground-muted shrink-0">IP</span>
            <span class=":uno: font-mono text-right break-all tabular-nums">
              {{ visitorDetails.ipAddress }}
            </span>
          </div>
          <div v-if="visitorDetails.userAgent" class=":uno: flex gap-3 items-start justify-between">
            <span class=":uno: text-foreground-muted shrink-0">设备</span>
            <span class=":uno: text-foreground-muted text-right break-all line-clamp-2">
              {{ visitorDetails.userAgent }}
            </span>
          </div>
        </div>
      </template>
    </VPopover>

    <span
      v-if="role === 'author'"
      class=":uno: text-[11px] text-primary-strong leading-tight font-medium px-1.5 py-0.5 rounded-full bg-primary-soft shrink-0"
    >
      作者
    </span>
    <span
      v-else-if="role === 'guest'"
      class=":uno: text-[11px] text-foreground-muted leading-tight font-medium px-1.5 py-0.5 rounded-full bg-surface-muted shrink-0"
    >
      访客
    </span>
  </span>
</template>
