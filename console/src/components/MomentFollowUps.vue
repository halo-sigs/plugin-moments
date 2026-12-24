<script setup lang="ts">
import type { Moment, MomentFollowUp } from "@/api/generated";
import { VButton } from "@halo-dev/components";
import { stores, utils } from "@halo-dev/ui-shared";
import { useQueryClient } from "@tanstack/vue-query";
import { computed, ref, watch } from "vue";
import Sprout from "~icons/lucide/sprout";
import FollowUpEditor from "./FollowUpEditor.vue";

const props = defineProps<{ moment: Moment; uc: boolean }>();
const userStore = stores.currentUser();
const queryClient = useQueryClient();
const editing = ref(false);
const followUps = ref<MomentFollowUp[]>(props.moment.spec.followUps || []);
const canAppend = computed(
  () =>
    userStore.currentUser?.user.metadata.name === props.moment.spec.owner &&
    !props.moment.metadata.deletionTimestamp &&
    utils.permission.has([props.uc ? "uc:plugin:moments:publish" : "plugin:moments:manage"])
);
watch(
  () => props.moment,
  (moment) => {
    followUps.value = moment.spec.followUps || [];
  }
);

function onSaved(moment: Moment) {
  followUps.value = moment.spec.followUps || [];
  queryClient.invalidateQueries({ queryKey: ["plugin:moments:list"] });
}
</script>

<template>
  <section v-if="followUps.length || canAppend" class=":uno: mt-4" aria-label="后续" @dblclick.stop>
    <div v-if="followUps.length" class=":uno: border-primary/30 border-l-2 pl-3.5">
      <h3
        class=":uno: m-0 mb-3 flex items-center gap-1.5 text-control-xs font-medium text-primary-strong"
      >
        <Sprout class=":uno: size-3.5 shrink-0" aria-hidden="true" />后续
      </h3>
      <ol class=":uno: m-0 list-none space-y-3.5 p-0">
        <li v-for="followUp in followUps" :key="followUp.id">
          <time
            class=":uno: text-control-xs text-foreground-muted"
            :datetime="followUp.createdAt"
            :title="utils.date.format(followUp.createdAt)"
            >{{ utils.date.format(followUp.createdAt, "YYYY-MM-DD HH:mm") }}</time
          >
          <p
            class=":uno: mt-1 mb-0 text-control-md leading-[1.8] whitespace-pre-wrap text-foreground-secondary break-anywhere"
          >
            {{ followUp.content }}
          </p>
        </li>
      </ol>
    </div>
    <VButton
      v-if="canAppend && followUps.length < 100"
      class=":uno: mt-2"
      size="sm"
      variant="ghost"
      @click="editing = true"
    >
      <template #icon>
        <Sprout aria-hidden="true" />
      </template>
      添加后续
    </VButton>
    <FollowUpEditor
      v-if="editing && canAppend"
      :moment="moment"
      :uc="uc"
      @saved="onSaved"
      @close="editing = false"
    />
  </section>
</template>
