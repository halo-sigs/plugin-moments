import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";

test("pinning and unpinning only patch the pin flag and refresh the list", async () => {
  const file = new URL("../src/components/MomentItem.vue", import.meta.url);
  const { descriptor } = parse(readFileSync(file, "utf8"));
  const script = compileScript(descriptor, { id: "MomentItem" });
  const js = ts.transpile(script.content, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const patches = [];
  const refreshed = [];
  const modules = {
    vue,
    "@/api": {
      momentsCoreApiClient: { moment: { patchMoment: async (patch) => patches.push(patch) } },
    },
    "@halo-dev/components": { Toast: { success() {} } },
    "@halo-dev/ui-shared": { utils: { permission: { has: () => true } } },
    "@tanstack/vue-query": {
      useQueryClient: () => ({ invalidateQueries: ({ queryKey }) => refreshed.push(queryKey) }),
    },
  };
  const exports = {};
  new Function("require", "exports", js)((id) => modules[id] ?? {}, exports);
  const moment = vue.reactive({ metadata: { name: "older" }, spec: {} });
  const item = exports.default.setup({ listedMoment: { moment } }, { expose() {}, emit() {} });

  for (const pinned of [true, false]) {
    await Promise.all([item.handleTogglePinned(), item.handleTogglePinned()]);
    assert.deepEqual(patches.splice(0), [
      { name: "older", jsonPatchInner: [{ op: "add", path: "/spec/pinned", value: pinned }] },
    ]);
    assert.deepEqual(refreshed.splice(0), [["plugin:moments:list"]]);
    moment.spec.pinned = pinned;
  }
});
