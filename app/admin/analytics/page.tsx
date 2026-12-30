import React from "react";
import { requireAdminPageRoles } from "@/lib/auth/guards";
import { MANAGEMENT_ROLES } from "@/lib/auth/roles";
import { addDaysWarsaw, getWarsawDateStr } from "@/lib/time/warsaw";
import { getAnalyticsDataAction } from "./actions";
import AnalyticsDashboard from "@/components/admin/analytics/analytics-dashboard";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "pl";
  return {
    title: locale === "en" ? "Analytics — Delhi Delicious Admin" : "Raporty i Analizy — Delhi Delicious Admin",
    robots: { index: false, follow: false },
  };
}

export default async function AdminAnalyticsPage() {
  await requireAdminPageRoles(MANAGEMENT_ROLES);

  // Resolve current locale
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "pl";
  const isEn = locale === "en";

  // 3. Define default date range (last 30 days) in Europe/Warsaw timezone
  const endDateStr = getWarsawDateStr();
  const startDateStr = addDaysWarsaw(endDateStr, -29);

  // 4. Fetch initial dataset server-side
  let initialData;
  try {
    initialData = await getAnalyticsDataAction(startDateStr, endDateStr);
  } catch (err) {
    console.error("Failed to load initial analytics:", err);
  }

  return initialData ? (
    <AnalyticsDashboard
      initialData={initialData}
      defaultStartDate={startDateStr}
      defaultEndDate={endDateStr}
    />
  ) : (
    <div role="alert">
      <h1>{isEn ? "Analytics" : "Analizy"}</h1>
      {isEn ? "Failed to load analytics data. Please refresh the page." : "Nie udało się załadować danych. Odśwież stronę."}
    </div>
  );
}
