"use server";

import { z } from "zod";
import { validateAdminAccess } from "@/lib/auth/guards";
import { fetchAnalyticsRawData, AnalyticsData } from "@/lib/admin/analytics";
import { getWarsawDayUtcBounds } from "@/lib/time/warsaw";

const DateRangeSchema = z.object({
  startDateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format daty musi być YYYY-MM-DD / Date format must be YYYY-MM-DD"),
  endDateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format daty musi być YYYY-MM-DD / Date format must be YYYY-MM-DD"),
});

export async function getAnalyticsDataAction(
  startDateStr: string,
  endDateStr: string
): Promise<AnalyticsData> {
  // 1. Role-based server-side check (owner or manager only)
  await validateAdminAccess('reports');

  // 2. Validate input using Zod
  const result = DateRangeSchema.safeParse({ startDateStr, endDateStr });
  if (!result.success) {
    throw new Error(`Błędne parametry daty / Invalid date parameters: ${result.error.errors.map(e => e.message).join(", ")}`);
  }

  // 3. Validate bounds & limit range to maximum 12 months (366 days) using UTC calendar dates
  const startUtcCalendar = new Date(`${startDateStr}T00:00:00Z`);
  const endUtcCalendar = new Date(`${endDateStr}T00:00:00Z`);

  if (startUtcCalendar > endUtcCalendar) {
    throw new Error("Data początkowa musi być wcześniejsza niż końcowa. / Start date must be before or equal to end date.");
  }

  const diffDays = Math.round((endUtcCalendar.getTime() - startUtcCalendar.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  if (diffDays > 366) {
    throw new Error("Wybrany zakres dat nie może przekraczać 12 miesięcy. / The selected date range cannot exceed 12 months.");
  }

  // 4. Compute exact DST-safe UTC bounds for Europe/Warsaw days
  const { startUtcIso, endExclusiveUtcIso } = getWarsawDayUtcBounds(startDateStr, endDateStr);
  const endInclusiveUtcIso = new Date(Date.parse(endExclusiveUtcIso) - 1).toISOString();

  // 5. Call server-only helper to fetch and aggregate data
  return await fetchAnalyticsRawData(
    startUtcIso,
    endInclusiveUtcIso,
    startDateStr,
    endDateStr
  );
}
