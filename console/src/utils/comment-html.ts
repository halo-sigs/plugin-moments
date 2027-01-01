import sanitizeHtml from "sanitize-html";

const COMMENT_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
  allowedAttributes: {
    ...sanitizeHtml.defaults.allowedAttributes,
    a: [...(sanitizeHtml.defaults.allowedAttributes.a ?? []), "rel"],
    code: ["class"],
  },
  transformTags: {
    a: (tagName, attribs) => {
      if (!attribs.href) {
        return { tagName, attribs };
      }
      return {
        tagName,
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow ugc",
        },
      };
    },
  },
};

/**
 * Sanitize comment or reply HTML for safe rendering when no custom comment
 * content provider extension is active.
 *
 * Mirrors Halo Console's built-in `DefaultCommentContent` allowlist (standard
 * HTML tags plus `<img>` and `<code class="...">`) while enforcing safe link
 * attributes on anchors.
 *
 * @param content - Raw or rendered HTML string from a comment or reply.
 * @returns Sanitized HTML string safe to pass to `v-html`.
 *
 * @example
 * sanitizeCommentHtml('<p>Hello <script>alert(1)</script></p>')
 * // => '<p>Hello </p>'
 */
export function sanitizeCommentHtml(content?: string): string {
  if (!content) {
    return "";
  }
  return sanitizeHtml(content, COMMENT_SANITIZE_OPTIONS);
}
