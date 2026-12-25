import React from "react";
import { requireAdminPageRoles } from "@/lib/auth/guards";
import { MANAGEMENT_ROLES } from "@/lib/auth/roles";
import { addDaysWarsaw, getWarsawDateStr } from "@/lib/time/warsaw";
import { getPerformanceDataAction } from "./actions";
import PerformanceDashboard from "@/components/admin/performance/performance-dashboard";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "pl";
  return {
    title: locale === "en" ? "Operational Performance — Delhi Delicious Admin" : "Wydajność Operacyjna — Delhi Delicious Admin",
    robots: { index: false, follow: false },
  };
}

export default async function AdminPerformancePage() {
  await requireAdminPageRoles(MANAGEMENT_ROLES);

  // Resolve current locale
  const cookieStore = await cookies();
  const locale = cookieStore.get("NEXT_LOCALE")?.value || "pl";

  // 3. Define default date range (last 30 days) in Europe/Warsaw timezone
  const endDateStr = getWarsawDateStr();
  const startDateStr = addDaysWarsaw(endDateStr, -29);

  // 4. Fetch initial dataset server-side
  let initialData = null;
  try {
    initialData = await getPerformanceDataAction(startDateStr, endDateStr);
  } catch (err) {
    console.error("Failed to load initial performance data:", err);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-serif font-bold text-foreground">
          {locale === "en" ? "Operational Performance" : "Wydajność Operacyjna"}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {locale === "en" 
            ? "Monitor kitchen preparation speeds, delivery fulfillment rates, and booking response times."
            : "Monitoruj czas przygotowania dań, terminowość dostaw oraz wskaźniki rezerwacji."}
        </p>
      </div>

      {initialData ? (
        <PerformanceDashboard
          initialData={initialData}
          defaultStartDate={startDateStr}
          defaultEndDate={endDateStr}
        />
      ) : (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-center text-red-600 [.admin-theme_&]:text-red-800">
          {locale === "en"
            ? "Failed to load performance reports. Please refresh the page."
            : "Nie udało się załadować raportów wydajności. Spróbuj odświeżyć stronę."}
        </div>
      )}
    </div>
  );
}
