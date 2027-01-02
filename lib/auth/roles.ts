export const ADMIN_ROLES = ['owner','manager','kitchen','waiter','driver','custom'] as const;
export type UserRole = typeof ADMIN_ROLES[number];
export const capabilities = {
  pos:['POS · all modes and customer lookup','POS · wszystkie tryby i wyszukiwanie klientów'],
  pos_table:['POS · dine-in only','POS · tylko na miejscu'],
  orders:['Orders & customer details','Zamówienia i dane klientów'],
  kitchen:['Kitchen display','Kuchnia'],
  tables:['Table service & settlement','Obsługa i rozliczanie stolików'],
  reservations:['Reservations','Rezerwacje'],
  dispatch:['All deliveries & assignment','Wszystkie dostawy i przydział'],
  drive:['Assigned deliveries','Przydzielone dostawy'],
  reports:['Dashboard & financial reports','Pulpit i finanse'],
  menu:['Menu & prices','Menu i ceny'],
  messages:['Messages & reviews','Wiadomości i opinie'],
  settings:['Restaurant settings','Ustawienia restauracji'],
  team:['Team directory','Zespół'],
  health:['System health','Stan systemu']
} as const;
export type Permission = keyof typeof capabilities | 'owner';
export const MANAGEMENT_ROLES: readonly UserRole[]=['owner','manager'];
export const KITCHEN_ROLES: readonly UserRole[]=['owner','manager','kitchen'];
export const DELIVERY_AND_SERVICE_ROLES: readonly UserRole[]=['owner','manager','driver','waiter'];
export function isValidAdminRole(value:unknown):value is UserRole {
  return typeof value==='string' && (ADMIN_ROLES as readonly string[]).includes(value);
}
const routes:Record<string,Permission[]>={
  '/admin':['reports'], '/admin/orders':['orders'], '/admin/kds':['kitchen'],
  '/admin/tables':['tables'], '/admin/delivery':['drive','dispatch'], '/admin/reservations':['reservations'],
  '/admin/menu':['menu'], '/admin/inquiries':['messages'], '/admin/reviews':['messages'],
  '/admin/analytics':['reports'], '/admin/order-summary':['reports'], '/admin/performance':['reports'],
  '/admin/settings':['settings'], '/admin/orders/new':['pos','pos_table'], '/admin/users':['team'], '/admin/health':['health']
};
export function canRoleAccessAdminPath(role:unknown, pathname:string, permissions?:readonly Permission[]) {
  if(!isValidAdminRole(role)) return false;
  const path=pathname.split(/[?#]/)[0].replace(/\/+$/,'');
  if(path==='/admin/promotions')return role==='owner'
  if(path==='/admin/workforce')return permissions?permissions.length>0:role!=='custom'
  const required=routes[path] ?? routes[path.split('/').slice(0,3).join('/')];
  if (!required) return false;
  if(role==='owner') return true;
  const defaults:Partial<Record<UserRole, Permission[]>>={kitchen:['kitchen'],waiter:['tables','reservations','pos_table'],driver:['drive'],manager:Object.keys(capabilities) as Permission[]};
  return required.some(key=>(permissions ?? defaults[role] ?? []).includes(key));
}
export const canRoleSeeNavHref=canRoleAccessAdminPath;
export function getRoleLandingPage(role:unknown, permissions?:readonly Permission[]) {
  return Object.keys(routes).find(path=>canRoleAccessAdminPath(role,path,permissions)) ?? '/admin/login';
}
