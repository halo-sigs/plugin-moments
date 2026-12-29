import type { useTagQueryFetchProps } from "@/composables/use-tag";
import {
  InputRule,
  Mark,
  PluginKey,
  VueRenderer,
  markInputRule,
  markPasteRule,
  mergeAttributes,
  type Editor,
  type Range,
} from "@halo-dev/richtext-editor";
import type { UseQueryReturnType } from "@tanstack/vue-query";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import type { Instance } from "tippy.js";
import tippy from "tippy.js";
import TagsExtensionView from "./TagsExtensionView.vue";

export interface TagOptions {
  HTMLAttributes: Record<string, unknown>;
  tagQueryFetch: (props: useTagQueryFetchProps) => UseQueryReturnType<unknown, unknown>;
  summaryQueryKey?: string;
}

export interface TagStorage {
  dismissedFrom: number | null;
}

declare module "@halo-dev/richtext-editor" {
  interface Commands<ReturnType> {
    tag: {
      /**
       * Set a tag mark
       */
      setTag: (name: string) => ReturnType;
    };
  }
}

export const inputRegex = /(?<=^|[ \u00a0])#([\u4E00-\u9FFFa-zA-Z0-9/_-]+)[ \u00a0]$/;
export const pasteRegex = /(?<=^|[ \u00a0])#([\u4E00-\u9FFFa-zA-Z0-9/_-]+)[ \u00a0]/g;

export const TagsExtension = Mark.create<TagOptions, TagStorage>({
  name: "tag",

  priority: 1000,

  addStorage() {
    return {
      dismissedFrom: null,
    };
  },

  addOptions() {
    return {
      HTMLAttributes: {
        class: "tag",
      },
      tagQueryFetch: () => {
        throw new Error("tagQueryFetch is not defined");
      },
      summaryQueryKey: undefined,
    };
  },

  excludes: "_",

  exitable: false,

  inclusive: false,

  addAttributes() {
    return {
      ...this.parent?.(),
      tagText: {
        default: null,
        renderHTML(attributes) {
          return {
            href: `/moments?tag=${encodeURI(attributes.tagText)}`,
            "data-pjax": "",
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "a",
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ["a", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setTag:
        (tag) =>
        ({ commands }) => {
          return commands.insertContent({
            type: "text",
            marks: [
              {
                type: this.name,
                attrs: {
                  tagText: tag,
                },
              },
            ],
            text: tag,
          });
        },
    };
  },

  addInputRules() {
    const baseRule = markInputRule({
      find: inputRegex,
      type: this.type,
      getAttributes(match) {
        return {
          tagText: match[1],
        };
      },
    });
    return [
      new InputRule({
        find: baseRule.find,
        handler: (ruleProps) => {
          if (this.storage.dismissedFrom === ruleProps.range.from) {
            this.storage.dismissedFrom = null;
            return null;
          }
          return baseRule.handler(ruleProps);
        },
      }),
    ];
  },

  addPasteRules() {
    return [
      markPasteRule({
        find: pasteRegex,
        type: this.type,
        getAttributes(match) {
          return {
            tagText: match[1],
          };
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        pluginKey: new PluginKey("tagsSuggestion"),
        editor: this.editor,
        char: "#",
        allowSpaces: false,
        allowedPrefixes: [" ", "\u00a0"],
        allow: ({ state, range }) => {
          const parentName = state.selection.$from.parent.type.name;
          if (parentName === "codeBlock") {
            return false;
          }
          const codeMark = state.schema.marks.code;
          if (codeMark && state.doc.rangeHasMark(range.from, range.to, codeMark)) {
            return false;
          }
          const tokenText = state.doc.textBetween(range.from, range.to, "\n", "\0");
          if (tokenText.startsWith("##") || /\s/.test(tokenText)) {
            return false;
          }
          return true;
        },
        render: () => {
          let component: VueRenderer | null = null;
          let popup: Instance | null = null;
          let dismissed = false;
          let activeRangeFrom: number | null = null;

          const cleanup = () => {
            popup?.destroy();
            popup = null;
            component?.destroy();
            component = null;
            dismissed = false;
            activeRangeFrom = null;
          };

          return {
            onStart: (props: SuggestionProps<unknown, string>) => {
              dismissed = false;
              this.storage.dismissedFrom = null;
              activeRangeFrom = props.range.from;
              component = new VueRenderer(TagsExtensionView, {
                props: {
                  ...props,
                  tagQueryFetch: this.options.tagQueryFetch,
                  summaryQueryKey: this.options.summaryQueryKey,
                },
                editor: props.editor,
              });

              if (!props.clientRect || !component.element) {
                return;
              }

              const instances = tippy("body", {
                getReferenceClientRect: () => props.clientRect?.() ?? new DOMRect(),
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: "manual",
                placement: "bottom-start",
                arrow: false,
                offset: [0, 6],
                theme: "moment-tag-popover",
              });
              popup = instances[0] ?? null;
            },

            onUpdate: (props: SuggestionProps<unknown, string>) => {
              activeRangeFrom = props.range.from;
              component?.updateProps({
                ...props,
                tagQueryFetch: this.options.tagQueryFetch,
                summaryQueryKey: this.options.summaryQueryKey,
              });

              if (dismissed || !props.clientRect || !popup) {
                return;
              }

              popup.setProps({
                getReferenceClientRect: () => props.clientRect?.() ?? new DOMRect(),
              });
            },

            onKeyDown: (props: SuggestionKeyDownProps) => {
              if (dismissed) {
                return false;
              }
              if (props.event.key === "Escape") {
                props.event.preventDefault();
                props.event.stopPropagation();
                dismissed = true;
                this.storage.dismissedFrom = activeRangeFrom;
                popup?.hide();
                return true;
              }

              const ref = component?.ref as
                | { onKeyDown?: (p: SuggestionKeyDownProps) => boolean }
                | undefined;
              return ref?.onKeyDown?.(props) ?? false;
            },

            onExit: () => {
              cleanup();
            },
          };
        },
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: string }) => {
          const cleanTag = typeof props === "string" ? props.trim() : "";
          if (!cleanTag) {
            return;
          }
          editor.chain().focus().deleteRange(range).setTag(cleanTag).insertContent(" ").run();
        },
      }),
    ];
  },
});
