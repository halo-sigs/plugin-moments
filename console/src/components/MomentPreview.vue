<script lang="ts" setup>
import type { ListedMoment } from "@/api/generated";
import ShikiDirective from "@/plugin-supports/shiki/directive";
import { resolveMediaGridColumns } from "@/utils/moment-insights";
import {
  IconArrowLeft,
  IconArrowRight,
  IconGitBranch,
  IconMessage,
  IconThumbUpLine,
  VButton,
} from "@halo-dev/components";
import { stores, utils } from "@halo-dev/ui-shared";
import { computed, inject, ref, shallowRef } from "vue";
import MingcuteMusic2Line from "~icons/mingcute/music-2-line";
import MingcuteVideoLine from "~icons/mingcute/video-line";
import EmotionAttachment from "./EmotionAttachment.vue";
import MomentFollowUps from "./MomentFollowUps.vue";
import PreviewDetailModal from "./PreviewDetailModal.vue";

const props = withDefaults(
  defineProps<{
    moment: ListedMoment;
    uc: boolean;
    commentsOpen?: boolean;
    hideFooter?: boolean;
  }>(),
  {
    commentsOpen: false,
    hideFooter: false,
  }
);

const { updateTagQuery } = inject("tag") as {
  tag: string;
  updateTagQuery: (tag: string) => void;
};

const emit = defineEmits<{
  (event: "switchEditMode"): void;
  (event: "toggleComments"): void;
}>();

const vLazy = {
  mounted: (el: HTMLElement) => {
    const iframes = el.querySelectorAll("iframe");
    iframes.forEach((iframe) => {
      iframe.loading = "lazy";
    });
    const imgs = el.querySelectorAll<HTMLImageElement>("img,image");
    imgs.forEach((img: HTMLImageElement) => {
      img.loading = "lazy";
    });
    const medium = el.querySelectorAll<HTMLMediaElement>("video,audio");
    medium.forEach((media: HTMLMediaElement) => {
      media.autoplay = false;
      media.preload = "metadata";
    });
  },
};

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
  if (tagName) {
    updateTagQuery(tagName);
  }
}

const mediums = computed(() => props.moment.moment.spec.content.medium || []);
const mediaGridColumns = computed(() => resolveMediaGridColumns(mediums.value.length));
const detailVisible = ref<boolean>(false);
const selectedIndex = ref<number>(0);

const selectedMedia = computed(() => {
  if (mediums.value.length === 0) {
    return undefined;
  }
  return mediums.value[selectedIndex.value];
});

const previewTitle = computed(() => {
  if (mediums.value.length <= 1) {
    return "预览";
  }
  return `预览 (${selectedIndex.value + 1} / ${mediums.value.length})`;
});

const handleSwitchEdit = () => {
  emit("switchEditMode");
};

const handleClickMedium = (index: number) => {
  selectedIndex.value = index;
  detailVisible.value = true;
};

const handlePrevMedia = () => {
  if (mediums.value.length <= 1) {
    return;
  }
  selectedIndex.value = (selectedIndex.value + mediums.value.length - 1) % mediums.value.length;
};

const handleNextMedia = () => {
  if (mediums.value.length <= 1) {
    return;
  }
  selectedIndex.value = (selectedIndex.value + 1) % mediums.value.length;
};

const getExtname = (type?: string) => {
  if (!type) {
    return "";
  }
  const ext = type.split("/");
  if (ext.length > 1 && ext[1]) {
    return ext[1].toLowerCase();
  }
  return "";
};

const userStore = stores.currentUser();
const followUpsRef = ref<{ openComposer?: () => void } | null>(null);
const followUpComposerOpen = shallowRef(false);

const canAppendFollowUp = computed(() => {
  const isOwner = userStore.currentUser?.user.metadata.name === props.moment.moment.spec.owner;
  const isActive = !props.moment.moment.metadata.deletionTimestamp;
  const hasPermission = utils.permission.has([
    props.uc ? "uc:plugin:moments:publish" : "plugin:moments:manage",
  ]);
  const followUpCount = props.moment.moment.spec.followUps?.length ?? 0;
  return isOwner && isActive && hasPermission && followUpCount < 100;
});

const pendingCommentsCount = computed(() => {
  const { totalComment, approvedComment } = props.moment.stats || {};
  return Math.max(0, (totalComment || 0) - (approvedComment || 0));
});

const totalCommentCount = computed(() => props.moment.stats?.totalComment || 0);

function handleOpenCommentList() {
  if (props.uc) {
    window.open(`/moments/${props.moment.moment.metadata.name}`, "_blank");
    return;
  }
  emit("toggleComments");
}

defineOptions({
  directives: {
    shiki: ShikiDirective,
  },
});
</script>
<template>
  <PreviewDetailModal
    v-if="detailVisible && selectedMedia"
    :media="selectedMedia"
    :title="previewTitle"
    @prev="handlePrevMedia"
    @next="handleNextMedia"
    @close="detailVisible = false"
  >
    <template v-if="mediums.length > 1" #actions>
      <VButton size="sm" variant="ghost" shape="circle" label="上一项" @click="handlePrevMedia">
        <template #icon>
          <IconArrowLeft />
        </template>
      </VButton>
      <VButton size="sm" variant="ghost" shape="circle" label="下一项" @click="handleNextMedia">
        <template #icon>
          <IconArrowRight />
        </template>
      </VButton>
    </template>
  </PreviewDetailModal>

  <div class=":uno: min-w-0 relative" @dblclick="handleSwitchEdit">
    <div
      v-lazy
      v-shiki
      class=":uno: halo-content halo-content-sm moment-preview-html overflow-x-auto"
      @click="handleContentClick"
      v-html="moment.moment.spec.content.html"
    ></div>

    <div v-if="mediums.length > 0" class=":uno: img-box pt-2.5 flex" @dblclick.stop>
      <ul
        class=":uno: m-0 p-0 list-none gap-2 grid w-full"
        :class="
          mediaGridColumns === 1
            ? ':uno: max-w-sm grid-cols-1'
            : mediaGridColumns === 2
              ? ':uno: max-w-md grid-cols-2'
              : ':uno: max-w-lg grid-cols-3'
        "
        role="list"
      >
        <li
          v-for="(media, index) in mediums"
          :key="`${media.url}-${index}`"
          class=":uno: border border-border rounded-base bg-surface-muted cursor-pointer transition-all overflow-hidden hover:border-border-strong"
        >
          <div
            :class="
              mediaGridColumns === 1
                ? ':uno: aspect-video max-h-72'
                : mediaGridColumns === 2
                  ? ':uno: aspect-[4/3]'
                  : ':uno: aspect-square'
            "
            @click="handleClickMedium(index)"
          >
            <template v-if="media.type === 'PHOTO'">
              <img
                :src="
                  utils.attachment.getThumbnailUrl(media.url!, mediaGridColumns === 1 ? 'M' : 'S')
                "
                class=":uno: size-full object-cover"
                loading="lazy"
              />
            </template>
            <template v-else-if="media.type === 'VIDEO'">
              <div
                class=":uno: text-foreground-secondary bg-surface-muted flex flex-col gap-1.5 size-full items-center justify-center"
              >
                <MingcuteVideoLine class=":uno: size-6" />
                <span class=":uno: text-control-xs text-foreground-muted uppercase">
                  {{ getExtname(media.originType) || "VIDEO" }}
                </span>
              </div>
            </template>
            <template v-else-if="media.type === 'AUDIO'">
              <div
                class=":uno: text-foreground-secondary bg-surface-muted flex flex-col gap-1.5 size-full items-center justify-center"
              >
                <MingcuteMusic2Line class=":uno: size-6" />
                <span class=":uno: text-control-xs text-foreground-muted uppercase">
                  {{ getExtname(media.originType) || "AUDIO" }}
                </span>
              </div>
            </template>
          </div>
        </li>
      </ul>
    </div>

    <EmotionAttachment :value="moment.moment.spec.emotion" @dblclick.stop />

    <MomentFollowUps
      ref="followUpsRef"
      :moment="moment.moment"
      :uc="uc"
      @update:composer-open="followUpComposerOpen = $event"
    />

    <div v-if="!hideFooter" class=":uno: mt-3.5 flex gap-3 items-center" @dblclick.stop>
      <div class=":uno: text-control-sm text-foreground-secondary inline-flex gap-1 items-center">
        <IconThumbUpLine class=":uno: size-4" />
        <span class=":uno: tabular-nums">{{ moment.stats.upvote || 0 }}</span>
      </div>
      <VButton
        size="sm"
        :variant="commentsOpen ? 'soft' : 'ghost'"
        :color="commentsOpen ? 'primary' : 'neutral'"
        :label="uc ? '在新窗口查看评论' : commentsOpen ? '收起评论' : '展开评论'"
        @click="handleOpenCommentList"
      >
        <template #icon>
          <IconMessage />
        </template>
        <span class=":uno: tabular-nums">{{ totalCommentCount }}</span>
        <span
          v-if="pendingCommentsCount > 0"
          class=":uno: text-control-xs text-warning-strong ml-1"
        >
          （{{ pendingCommentsCount }} 待审）
        </span>
      </VButton>
      <VButton
        v-if="canAppendFollowUp && !followUpComposerOpen"
        class=":uno: moment-item-hover-action"
        size="sm"
        variant="ghost"
        @click="followUpsRef?.openComposer?.()"
      >
        <template #icon>
          <IconGitBranch aria-hidden="true" />
        </template>
        添加后续
      </VButton>
    </div>
  </div>
</template>
