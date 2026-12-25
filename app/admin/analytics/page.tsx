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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-serif font-bold text-foreground">
          {isEn ? "Analytics" : "Raporty i Analizy"}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {isEn
            ? "Monitor sales, reservations, and dish popularity in real time."
            : "Monitoruj sprzedaż, rezerwacje i popularność dań w czasie rzeczywistym."}
        </p>
      </div>

      {initialData ? (
        <AnalyticsDashboard
          initialData={initialData}
          defaultStartDate={startDateStr}
          defaultEndDate={endDateStr}
        />
      ) : (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-center text-red-600 [.admin-theme_&]:text-red-800">
          {isEn
            ? "Failed to load analytics data. Please refresh the page."
            : "Nie udało się załadować danych analitycznych. Spróbuj odświeżyć stronę."}
        </div>
      )}
    </div>
  );
}
