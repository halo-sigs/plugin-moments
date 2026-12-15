<script lang="ts" setup>
import type { ListedMoment } from "@/api/generated";
import ShikiDirective from "@/plugin-supports/shiki/directive";
import {
  IconArrowLeft,
  IconArrowRight,
  IconMessage,
  IconThumbUpLine,
  VButton,
} from "@halo-dev/components";
import { utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { computed, inject, ref } from "vue";
import LucideFileAudio from "~icons/lucide/file-audio";
import LucideFileVideo from "~icons/lucide/file-video";
import EmotionAttachment from "./EmotionAttachment.vue";
import MomentFollowUps from "./MomentFollowUps.vue";
import PreviewDetailModal from "./PreviewDetailModal.vue";

const props = defineProps<{
  moment: ListedMoment;
  uc: boolean;
}>();

const { updateTagQuery } = inject("tag") as {
  tag: string;
  updateTagQuery: (tag: string) => void;
};

const emit = defineEmits<{
  (event: "switchEditMode"): void;
}>();

const queryClient = useQueryClient();

const vLazy = {
  mounted: (el: HTMLElement) => {
    // iframe
    const iframes = el.querySelectorAll("iframe");
    iframes.forEach((iframe) => {
      iframe.loading = "lazy";
    });
    // 图片
    const imgs = el.querySelectorAll<HTMLImageElement>("img,image");
    imgs.forEach((img: HTMLImageElement) => {
      img.loading = "lazy";
    });
    // 视频，音频
    const medium = el.querySelectorAll<HTMLMediaElement>("video,audio");
    medium.forEach((media: HTMLMediaElement) => {
      media.autoplay = false;
      media.preload = "metadata";
    });
  },
};

const vTag = {
  mounted: (el: HTMLElement) => {
    const tagNodes = el.querySelectorAll("a.tag");
    for (const node of tagNodes) {
      node.addEventListener("click", (event) => {
        event.preventDefault();
        const tagName = node.textContent;
        if (tagName) {
          updateTagQuery(node.textContent || "");
        }
      });
    }
  },
};

const mediums = ref(props.moment.moment.spec.content.medium || []);
const detailVisible = ref<boolean>(false);
const selectedIndex = ref<number>(0);
const selectedMedia = computed(() => {
  if (mediums.value.length == 0) {
    return undefined;
  }
  return mediums.value[selectedIndex.value];
});

const handleSwitchEdit = () => {
  emit("switchEditMode");
};

const handleClickMedium = (index: number) => {
  selectedIndex.value = index;
  detailVisible.value = true;
};

const getExtname = (type?: string) => {
  if (!type) {
    return "";
  }
  const ext = type.split("/");
  if (ext.length > 1) {
    if (ext) return ext[1].toLowerCase();
  }
  return "";
};

const commentText = computed(() => {
  const { totalComment, approvedComment } = props.moment.stats || {};

  let text = totalComment || "0";

  const pendingComments = (totalComment || 0) - (approvedComment || 0);

  if (pendingComments > 0) {
    text += `（${pendingComments} 条待审核）`;
  }
  return text;
});

const commentListVisible = ref(false);
const commentSubjectRefKey = `moment.halo.run/Moment/${props.moment.moment.metadata.name}`;

function onCommentListClose() {
  commentListVisible.value = false;

  queryClient.invalidateQueries({
    queryKey: ["plugin:moments:list"],
  });
}

function handleOpenCommentList() {
  if (props.uc) {
    window.open(`/moments/${props.moment.moment.metadata.name}`, "_blank");
    return;
  }
  commentListVisible.value = true;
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
    @close="detailVisible = false"
  >
    <template #actions>
      <VButton
        size="sm"
        variant="ghost"
        shape="circle"
        label="上一项"
        @click="selectedIndex = (selectedIndex + mediums.length - 1) % mediums.length"
      >
        <template #icon>
          <IconArrowLeft />
        </template>
      </VButton>
      <VButton
        size="sm"
        variant="ghost"
        shape="circle"
        label="下一项"
        @click="selectedIndex = (selectedIndex + 1) % mediums.length"
      >
        <template #icon>
          <IconArrowRight />
        </template>
      </VButton>
    </template>
  </PreviewDetailModal>
  <div class=":uno: relative overflow-hidden" @dblclick="handleSwitchEdit">
    <div
      v-lazy
      v-tag
      v-shiki
      class=":uno: halo-content halo-content-sm moment-preview-html"
      v-html="moment.moment.spec.content.html"
    ></div>

    <div
      v-if="!!moment.moment.spec.content.medium && moment.moment.spec.content.medium.length > 0"
      class=":uno: img-box pt-2 flex"
    >
      <ul class=":uno: gap-1.5 grid grid-cols-3 w-full !pl-0 sm:w-1/2" role="list">
        <li
          v-for="(media, index) in moment.moment.spec.content.medium"
          :key="index"
          class=":uno: border border-border rounded-md inline-block cursor-pointer overflow-hidden"
        >
          <div class=":uno: aspect-square" @click="handleClickMedium(index)">
            <template v-if="media.type == 'PHOTO'">
              <img
                :src="utils.attachment.getThumbnailUrl(media.url!, 'S')"
                class=":uno: size-full object-cover"
                loading="lazy"
              />
            </template>
            <template v-else-if="media.type == 'VIDEO'">
              <div
                class=":uno: bg-surface-muted flex flex-col size-full items-center justify-center space-y-1"
              >
                <LucideFileVideo />
                <span class=":uno: text-control-xs text-foreground-muted">
                  {{ getExtname(media.originType) }}
                </span>
              </div>
            </template>
            <template v-else-if="media.type == 'AUDIO'">
              <div
                class=":uno: bg-surface-muted flex flex-col size-full items-center justify-center space-y-1"
              >
                <LucideFileAudio />
                <span class=":uno: text-control-xs text-foreground-muted">
                  {{ getExtname(media.originType) }}
                </span>
              </div>
            </template>
          </div>
        </li>
      </ul>
    </div>

    <EmotionAttachment :value="moment.moment.spec.emotion" />

    <MomentFollowUps :moment="moment.moment" :uc="uc" />

    <div class=":uno: mt-4 flex gap-3 items-center">
      <div class=":uno: text-foreground-secondary inline-flex gap-1 items-center">
        <IconThumbUpLine />
        <span class=":uno: text-control-md">{{ moment.stats.upvote }}</span>
      </div>
      <VButton
        size="sm"
        variant="ghost"
        :label="uc ? '在新窗口查看评论' : '查看评论'"
        @click="handleOpenCommentList"
      >
        <template #icon>
          <IconMessage />
        </template>
        {{ commentText }}
      </VButton>
    </div>

    <SubjectQueryCommentListModal
      v-if="commentListVisible && !uc"
      :subject-ref-key="commentSubjectRefKey"
      @close="onCommentListClose"
    />
  </div>
</template>
