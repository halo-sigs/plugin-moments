import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/utils/moment-insights.ts", import.meta.url), "utf8");

function loadInsightsUtils() {
  const js = ts.transpile(source, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}

test("buildHeatmapWeeks generates 12 columns ending on today with accurate levels", () => {
  const { buildHeatmapWeeks, resolveHeatmapLevel } = loadInsightsUtils();
  const today = new Date(2026, 11, 26); // 2026-12-26
  const weeks = buildHeatmapWeeks(
    {
      "2026-12-26": 5,
      "2026-12-25": 3,
      "2026-12-24": 2,
      "2026-12-23": 1,
    },
    12,
    today
  );

  assert.equal(weeks.length, 12);
  assert.equal(
    weeks.reduce((sum, col) => sum + col.days.length, 0),
    84
  );

  const lastWeek = weeks[weeks.length - 1];
  const lastDay = lastWeek.days[lastWeek.days.length - 1];
  assert.equal(lastDay.date, "2026-12-26");
  assert.equal(lastDay.isToday, true);
  assert.equal(lastDay.count, 5);
  assert.equal(lastDay.level, 4);

  const labeledCols = weeks
    .map((week, idx) => (week.monthLabel ? idx : -1))
    .filter((idx) => idx >= 0);
  for (let i = 1; i < labeledCols.length; i++) {
    assert.ok(labeledCols[i] - labeledCols[i - 1] >= 2);
  }

  assert.equal(resolveHeatmapLevel(0), 0);
  assert.equal(resolveHeatmapLevel(1), 1);
  assert.equal(resolveHeatmapLevel(2), 2);
  assert.equal(resolveHeatmapLevel(4), 3);
  assert.equal(resolveHeatmapLevel(5), 4);
});

test("buildHeatmapRows orders 84 days horizontally left-to-right across 7 rows of 12", () => {
  const { buildHeatmapRows } = loadInsightsUtils();
  const today = new Date(2026, 11, 28); // 2026-12-28
  const rows = buildHeatmapRows(
    {
      "2026-12-28": 4,
      "2026-12-27": 2,
    },
    84,
    12,
    today
  );

  assert.equal(rows.length, 7);
  assert.equal(
    rows.reduce((sum, row) => sum + row.days.length, 0),
    84
  );

  // Consecutive horizontal cells advance by +1 day left-to-right
  assert.equal(rows[0].days[0].date, "2026-10-06");
  assert.equal(rows[0].days[1].date, "2026-10-07");
  assert.equal(rows[0].days[2].date, "2026-10-08");
  assert.equal(rows[0].monthLabel, "10月");

  const lastRow = rows[rows.length - 1];
  assert.equal(lastRow.days[lastRow.days.length - 2].date, "2026-12-27");
  assert.equal(lastRow.days[lastRow.days.length - 1].date, "2026-12-28");
  assert.equal(lastRow.days[lastRow.days.length - 1].isToday, true);
  assert.equal(lastRow.days[lastRow.days.length - 1].level, 3);

  const labels = rows.map((row) => row.monthLabel).filter(Boolean);
  assert.deepEqual(labels, ["10月", "11月", "12月"]);
});

test("buildTagTree aggregates slash-delimited tags and supports filtering", () => {
  const { buildTagTree } = loadInsightsUtils();
  const stats = [
    { name: "开发/Halo", count: 4 },
    { name: "开发/Vue", count: 2 },
    { name: "设计", count: 3 },
    { name: "生活/摄影", count: 1 },
  ];

  const tree = buildTagTree(stats);
  assert.equal(tree.length, 3);
  assert.equal(tree[0].name, "开发");
  assert.equal(tree[0].count, 6);
  assert.deepEqual(
    tree[0].children.map((c) => [c.fullName, c.label, c.count]),
    [
      ["开发/Halo", "Halo", 4],
      ["开发/Vue", "Vue", 2],
    ]
  );

  const filtered = buildTagTree(stats, "halo");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].name, "开发");
  assert.equal(filtered[0].children.length, 1);
  assert.equal(filtered[0].children[0].fullName, "开发/Halo");
});

test("resolveMediaGridColumns picks balanced layouts for 1 to 9 items", () => {
  const { resolveMediaGridColumns } = loadInsightsUtils();
  assert.equal(resolveMediaGridColumns(1), 1);
  assert.equal(resolveMediaGridColumns(2), 2);
  assert.equal(resolveMediaGridColumns(3), 3);
  assert.equal(resolveMediaGridColumns(4), 2);
  assert.equal(resolveMediaGridColumns(5), 3);
  assert.equal(resolveMediaGridColumns(9), 3);
});

test("yearly month stats and month range dates handle multi-month and leap year spans", () => {
  const {
    buildYearlyMonthStats,
    resolveMonthRangeDates,
    resolvePeriodEndDate,
    formatLocalDateKey,
  } = loadInsightsUtils();

  const stats = buildYearlyMonthStats(2026, {
    "2026-03-02": 2,
    "2026-03-18": 3,
    "2026-12-28": 1,
    "2025-03-01": 9,
  });
  assert.equal(stats.length, 12);
  assert.equal(stats[2].month, 3);
  assert.equal(stats[2].count, 5);
  assert.equal(stats[2].ratio, 1);
  assert.equal(stats[11].count, 1);
  assert.equal(stats[11].ratio, 0.2);

  assert.deepEqual(resolveMonthRangeDates(2024, 2, 2), {
    start: "2024-02-01",
    end: "2024-02-29",
  });
  assert.deepEqual(resolveMonthRangeDates(2026, 6, 3), {
    start: "2026-03-01",
    end: "2026-06-30",
  });

  const prevEnd = resolvePeriodEndDate(12, -1, new Date(2026, 11, 28));
  assert.equal(formatLocalDateKey(prevEnd), "2026-10-05");
});
