export const PUBLIC_CLIENT_NAMESPACES = [
  'menu',
  'openingHours',
  'order',
  'reservations',
  'contact',
  'nav',
  'common',
  'error404',
  'gallery',
] as const;

export const ADMIN_CLIENT_NAMESPACES = [
  'manualOrder',
  'adminMenu',
  'menu',
  'adminReservations',
  'adminOrders',
  'kds',
  'adminSidebar',
  'adminTopbar',
  'adminDashboard',
  'deliveryDashboard',
  'adminInquiries',
  'common',
  'nav',
] as const;

export function pickClientMessages(
  messages: Record<string, any>,
  namespaces: readonly string[]
): Record<string, any> {
  const picked: Record<string, any> = {};
  for (const ns of namespaces) {
    if (ns in messages) {
      picked[ns] = messages[ns];
    }
  }
  return picked;
}
