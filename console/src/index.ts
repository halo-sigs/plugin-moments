import type { Extension } from "@halo-dev/api-client";
import { type CommentSubjectRefResult, definePlugin, utils } from "@halo-dev/ui-shared";
import "uno.css";
import { defineAsyncComponent, markRaw } from "vue";
import MingcuteMomentsLine from "~icons/mingcute/moment-line";
import type { Moment } from "./api/generated";
import "./styles/index.scss";

export default definePlugin({
  components: {},
  routes: [
    {
      parentName: "Root",
      route: {
        path: "/moments",
        name: "Moments",
        component: () => import("@/views/MomentsList.vue"),
        meta: {
          permissions: ["plugin:moments:view"],
          menu: {
            name: "瞬间",
            group: "content",
            icon: markRaw(MingcuteMomentsLine),
          },
        },
      },
    },
  ],
  ucRoutes: [
    {
      parentName: "Root",
      route: {
        path: "/moments",
        name: "Moments",
        component: () => import("@/uc/MomentsList.vue"),
        meta: {
          permissions: ["uc:plugin:moments:publish"],
          menu: {
            name: "瞬间",
            group: "content",
            icon: markRaw(MingcuteMomentsLine),
          },
        },
      },
    },
  ],
  extensionPoints: {
    "console:dashboard:widgets:create": () => {
      return [
        {
          id: "composer",
          component: markRaw(
            defineAsyncComponent(() => import("@/widgets/DashboardMomentWidget.vue"))
          ),
          group: "瞬间",
          defaultSize: {
            w: 6,
            h: 8,
            minW: 3,
            minH: 6,
            maxW: 12,
            maxH: 16,
          },
          permissions: ["plugin:moments:manage"],
        },
      ];
    },
    "comment:subject-ref:create": () => {
      return [
        {
          kind: "Moment",
          group: "moment.halo.run",
          resolve: (subject: Extension): CommentSubjectRefResult => {
            const moment = subject as Moment;
            return {
              label: "瞬间",
              title: determineMomentTitle(moment),
              externalUrl: `/moments/${moment.metadata.name}`,
              route: {
                name: "Moments",
              },
            };
          },
        },
      ];
    },
  },
});

const determineMomentTitle = (moment: Moment) => {
  const pureContent = stripHtmlTags(moment.spec.content.raw || "");
  const title = !pureContent?.trim()
    ? utils.date.format(new Date(moment.spec.releaseTime || ""))
    : pureContent;
  return title?.substring(0, 100);
};

const stripHtmlTags = (str: string) => {
  // strip html tags
  const stripped = str?.replace(/<\/?[^>]+(>|$)/gi, "") || "";
  // strip newlines and collapse spaces
  return stripped.replace(/\n/g, " ").replace(/\s+/g, " ");
};
