"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fetchPerformanceRawData, PerformanceData } from "@/lib/admin/performance";

const DateRangeSchema = z.object({
  startDateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format daty musi być YYYY-MM-DD / Date format must be YYYY-MM-DD"),
  endDateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format daty musi być YYYY-MM-DD / Date format must be YYYY-MM-DD"),
});

function getWarsawOffsetMinutes(dateStr: string): number {
  const temp = new Date(`${dateStr}T12:00:00Z`);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hour12: false,
  });
  const parts = formatter.formatToParts(temp);
  const getVal = (type: string) => parseInt(parts.find((p) => p.type === type)!.value);

  const yr = getVal("year");
  const mo = getVal("month") - 1;
  const dy = getVal("day");
  let hr = getVal("hour");
  if (hr === 24) hr = 0;
  const mn = getVal("minute");
  const sc = getVal("second");

  const warsawTimeUtc = Date.UTC(yr, mo, dy, hr, mn, sc);
  return (warsawTimeUtc - temp.getTime()) / 60000;
}

export async function getPerformanceDataAction(
  startDateStr: string,
  endDateStr: string
): Promise<PerformanceData> {
  await (await import('@/lib/auth/guards')).validateAdminAccess('reports');
  // 2. Date validation
  const result = DateRangeSchema.safeParse({ startDateStr, endDateStr });
  if (!result.success) {
    throw new Error(`Błędne parametry daty / Invalid date parameters: ${result.error.errors.map(e => e.message).join(", ")}`);
  }

  const startLocal = new Date(`${startDateStr}T00:00:00`);
  const endLocal = new Date(`${endDateStr}T23:59:59`);

  const diffTime = Math.abs(endLocal.getTime() - startLocal.getTime());
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  if (diffDays > 366) {
    throw new Error("Wybrany zakres dat nie może przekraczać 12 miesięcy. / The selected date range cannot exceed 12 months.");
  }

  if (startLocal > endLocal) {
    throw new Error("Data początkowa musi być wcześniejsza niż końcowa. / Start date must be before or equal to end date.");
  }

  // 3. Compute UTC bounds for Warsaw days
  const offsetStart = getWarsawOffsetMinutes(startDateStr);
  const offsetEnd = getWarsawOffsetMinutes(endDateStr);

  const startDateUtc = new Date(new Date(`${startDateStr}T00:00:00.000Z`).getTime() - offsetStart * 60000).toISOString();
  const endDateUtc = new Date(new Date(`${endDateStr}T23:59:59.999Z`).getTime() - offsetEnd * 60000).toISOString();

  // 4. Fetch aggregated data using server helper
  return await fetchPerformanceRawData(
    startDateUtc,
    endDateUtc,
    new Date(`${startDateStr}T00:00:00`),
    new Date(`${endDateStr}T00:00:00`)
  );
}
