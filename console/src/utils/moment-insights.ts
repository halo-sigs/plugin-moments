import type { MomentTagStat } from "@/api";

export interface HeatmapDayCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
}

export interface HeatmapWeekColumn {
  monthLabel?: string;
  days: HeatmapDayCell[];
}

export interface HeatmapRow {
  monthLabel?: string;
  days: HeatmapDayCell[];
}

export interface YearlyMonthStat {
  month: number;
  count: number;
  ratio: number;
  startDate: string;
  endDate: string;
}

export interface TagTreeChild {
  fullName: string;
  label: string;
  count: number;
}

export interface TagTreeNode {
  name: string;
  count: number;
  hasExactTag: boolean;
  children: TagTreeChild[];
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Formats a local Date instance as `YYYY-MM-DD`.
 */
export function formatLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;
}

/**
 * Checks whether a calendar year is a Gregorian leap year.
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Resolves the inclusive end Date for a stepped trailing-weeks period (`offset <= 0`).
 */
export function resolvePeriodEndDate(weeks = 12, periodOffset = 0, today: Date = new Date()): Date {
  const safeOffset = Math.min(0, Math.trunc(periodOffset));
  const anchor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  anchor.setDate(anchor.getDate() + safeOffset * weeks * 7);
  return anchor;
}

/**
 * Resolves the inclusive `YYYY-MM-DD` date span covering `startMonth..endMonth` in `year`.
 */
export function resolveMonthRangeDates(
  year: number,
  startMonth: number,
  endMonth: number
): { start: string; end: string } {
  const minMonth = Math.max(1, Math.min(startMonth, endMonth));
  const maxMonth = Math.min(12, Math.max(startMonth, endMonth));
  const lastDay = new Date(year, maxMonth, 0).getDate();
  return {
    start: `${year}-${padTwo(minMonth)}-01`,
    end: `${year}-${padTwo(maxMonth)}-${padTwo(lastDay)}`,
  };
}

/**
 * Aggregates daily counts into 12 monthly activity buckets for the specified calendar year.
 */
export function buildYearlyMonthStats(
  year: number,
  dailyCounts: Record<string, number> = {}
): YearlyMonthStat[] {
  const totals = new Array<number>(12).fill(0);
  const prefix = `${year}-`;
  for (const [dateKey, count] of Object.entries(dailyCounts)) {
    if (!dateKey.startsWith(prefix) || count <= 0) {
      continue;
    }
    const monthIndex = Number(dateKey.slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) {
      totals[monthIndex] += count;
    }
  }

  const maxCount = Math.max(...totals, 0);
  return totals.map((count, index) => {
    const month = index + 1;
    const range = resolveMonthRangeDates(year, month, month);
    return {
      month,
      count,
      ratio: maxCount > 0 ? count / maxCount : 0,
      startDate: range.start,
      endDate: range.end,
    };
  });
}

/**
 * Maps a daily moment count into a 0–4 heatmap intensity level.
 */
export function resolveHeatmapLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) {
    return 0;
  }
  if (count === 1) {
    return 1;
  }
  if (count === 2) {
    return 2;
  }
  if (count <= 4) {
    return 3;
  }
  return 4;
}

/**
 * Builds column-oriented heatmap data covering `weeks` trailing weeks ending on `endDate`.
 *
 * @param dailyCounts Map of `YYYY-MM-DD` date strings to daily counts.
 * @param weeks Number of 7-day columns to generate (defaults to 12).
 * @param endDate Inclusive end local date of the window (defaults to today).
 * @param today Reference local date representing real today for the today-border highlight.
 * @returns Ordered week columns from oldest to newest.
 */
export function buildHeatmapWeeks(
  dailyCounts: Record<string, number> = {},
  weeks = 12,
  endDate: Date = new Date(),
  today: Date = endDate
): HeatmapWeekColumn[] {
  const safeWeeks = Math.max(1, Math.min(weeks, 52));
  const totalDays = safeWeeks * 7;
  const anchor = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const todayKey = formatLocalDateKey(
    new Date(today.getFullYear(), today.getMonth(), today.getDate())
  );

  const flatCells: HeatmapDayCell[] = [];
  for (let offset = totalDays - 1; offset >= 0; offset--) {
    const day = new Date(anchor);
    day.setDate(anchor.getDate() - offset);
    const key = formatLocalDateKey(day);
    const count = dailyCounts[key] || 0;
    flatCells.push({
      date: key,
      count,
      level: resolveHeatmapLevel(count),
      isToday: key === todayKey,
    });
  }

  const columns: HeatmapWeekColumn[] = [];
  let lastMonth = -1;
  let lastLabelCol = -3;
  for (let col = 0; col < safeWeeks; col++) {
    const days = flatCells.slice(col * 7, col * 7 + 7);
    const firstDate = days[0]?.date;
    let monthLabel: string | undefined;
    if (firstDate) {
      const monthNumber = Number(firstDate.slice(5, 7));
      if (monthNumber !== lastMonth) {
        lastMonth = monthNumber;
        if (col - lastLabelCol >= 2) {
          monthLabel = `${monthNumber}月`;
          lastLabelCol = col;
        }
      }
    }
    columns.push({ monthLabel, days });
  }

  return columns;
}

/**
 * Builds row-oriented (horizontal, left-to-right) heatmap rows covering `totalDays`
 * ending on `endDate`, with `columns` cells per row (defaults to 7 rows × 12 columns = 84 days).
 *
 * @param dailyCounts Map of `YYYY-MM-DD` date strings to daily counts.
 * @param totalDays Total trailing days to generate (defaults to 84).
 * @param columns Cells per horizontal row (defaults to 12).
 * @param endDate Inclusive end local date of the window (defaults to today).
 * @param today Reference local date representing real today.
 * @returns Ordered horizontal rows from oldest (top) to newest (bottom), left-to-right within each row.
 */
export function buildHeatmapRows(
  dailyCounts: Record<string, number> = {},
  totalDays = 84,
  columns = 12,
  endDate: Date = new Date(),
  today: Date = endDate
): HeatmapRow[] {
  const safeDays = Math.max(1, Math.min(totalDays, 366));
  const safeColumns = Math.max(1, Math.min(columns, safeDays));
  const anchor = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const todayKey = formatLocalDateKey(
    new Date(today.getFullYear(), today.getMonth(), today.getDate())
  );

  const flatCells: HeatmapDayCell[] = [];
  for (let offset = safeDays - 1; offset >= 0; offset -= 1) {
    const day = new Date(anchor);
    day.setDate(anchor.getDate() - offset);
    const key = formatLocalDateKey(day);
    const count = dailyCounts[key] || 0;
    flatCells.push({
      date: key,
      count,
      level: resolveHeatmapLevel(count),
      isToday: key === todayKey,
    });
  }

  const rows: HeatmapRow[] = [];
  const rowCount = Math.ceil(flatCells.length / safeColumns);
  let lastLabeledMonth = -1;

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const days = flatCells.slice(rowIndex * safeColumns, (rowIndex + 1) * safeColumns);
    let monthLabel: string | undefined;

    if (rowIndex === 0 && days[0]) {
      const startMonth = Number(days[0].date.slice(5, 7));
      monthLabel = `${startMonth}月`;
      lastLabeledMonth = startMonth;
    } else {
      const firstOfMonth = days.find((cell) => cell.date.endsWith("-01"));
      if (firstOfMonth) {
        const nextMonth = Number(firstOfMonth.date.slice(5, 7));
        if (nextMonth !== lastLabeledMonth) {
          monthLabel = `${nextMonth}月`;
          lastLabeledMonth = nextMonth;
        }
      }
    }

    rows.push({ monthLabel, days });
  }

  return rows;
}

/**
 * Groups slash-delimited tags (e.g. `开发/Halo`) into a two-level sorted tag tree.
 *
 * @param tagStats Flat tag usage stats.
 * @param keyword Optional case-insensitive search keyword.
 * @returns Filtered and frequency-sorted tag tree nodes.
 */
export function buildTagTree(tagStats: MomentTagStat[] = [], keyword = ""): TagTreeNode[] {
  const roots = new Map<string, TagTreeNode>();

  for (const stat of tagStats) {
    const normalized = stat.name?.trim();
    if (!normalized) {
      continue;
    }

    const slashIndex = normalized.indexOf("/");
    const rootName = slashIndex > 0 ? normalized.slice(0, slashIndex) : normalized;
    const childLabel = slashIndex > 0 ? normalized.slice(slashIndex + 1) : "";

    let node = roots.get(rootName);
    if (!node) {
      node = {
        name: rootName,
        count: 0,
        hasExactTag: false,
        children: [],
      };
      roots.set(rootName, node);
    }

    node.count += stat.count;
    if (childLabel) {
      node.children.push({
        fullName: normalized,
        label: childLabel,
        count: stat.count,
      });
    } else {
      node.hasExactTag = true;
    }
  }

  const query = keyword.trim().toLowerCase();
  const result: TagTreeNode[] = [];

  for (const node of roots.values()) {
    node.children.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-CN"));

    if (!query) {
      result.push(node);
      continue;
    }

    const rootMatches = node.name.toLowerCase().includes(query);
    if (rootMatches) {
      result.push(node);
      continue;
    }

    const matchedChildren = node.children.filter((child) =>
      child.fullName.toLowerCase().includes(query)
    );
    if (matchedChildren.length > 0) {
      result.push({
        ...node,
        children: matchedChildren,
      });
    }
  }

  result.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
  return result;
}

/**
 * Determines the optimal media grid column count for a given attachment count.
 */
export function resolveMediaGridColumns(count: number): 1 | 2 | 3 {
  if (count <= 1) {
    return 1;
  }
  if (count === 2 || count === 4) {
    return 2;
  }
  return 3;
}
