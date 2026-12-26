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
 * Builds column-oriented heatmap data covering `weeks` trailing weeks ending on `today`.
 *
 * @param dailyCounts Map of `YYYY-MM-DD` date strings to daily counts.
 * @param weeks Number of 7-day columns to generate (defaults to 12).
 * @param today Reference local date representing today.
 * @returns Ordered week columns from oldest to newest.
 */
export function buildHeatmapWeeks(
  dailyCounts: Record<string, number> = {},
  weeks = 12,
  today: Date = new Date()
): HeatmapWeekColumn[] {
  const safeWeeks = Math.max(1, Math.min(weeks, 52));
  const totalDays = safeWeeks * 7;
  const anchor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayKey = formatLocalDateKey(anchor);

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
