export type UserRole = 'owner' | 'manager' | 'kitchen' | 'staff';

export const ADMIN_ROLES: readonly UserRole[] = ['owner', 'manager', 'kitchen', 'staff'] as const;
export const MANAGEMENT_ROLES: readonly UserRole[] = ['owner', 'manager'] as const;
export const KITCHEN_ROLES: readonly UserRole[] = ['owner', 'manager', 'kitchen'] as const;
export const DELIVERY_AND_SERVICE_ROLES: readonly UserRole[] = ['owner', 'manager', 'staff'] as const;

export const ROLE_LANDING_PAGES: Record<UserRole, string> = {
  owner: '/admin',
  manager: '/admin',
  kitchen: '/admin/kds',
  staff: '/admin/delivery',
};

export function isValidAdminRole(role: unknown): role is UserRole {
  return typeof role === 'string' && (ADMIN_ROLES as readonly string[]).includes(role);
}

export function getRoleLandingPage(role: unknown): string {
  if (!isValidAdminRole(role)) {
    return '/admin/login';
  }
  return ROLE_LANDING_PAGES[role];
}

export function canRoleAccessAdminPath(role: unknown, pathname: string): boolean {
  if (!isValidAdminRole(role)) return false;

  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/admin';
  if (role === 'owner' || role === 'manager') {
    return cleanPath === '/admin' || cleanPath.startsWith('/admin/');
  }

  if (role === 'kitchen') {
    return cleanPath === '/admin/kds' || cleanPath.startsWith('/admin/kds/');
  }

  if (role === 'staff') {
    return (
      cleanPath === '/admin/delivery' ||
      cleanPath.startsWith('/admin/delivery/') ||
      cleanPath === '/admin/tables' ||
      cleanPath.startsWith('/admin/tables/')
    );
  }

  return false;
}

export function canRoleSeeNavHref(role: unknown, href: string): boolean {
  return canRoleAccessAdminPath(role, href);
}
