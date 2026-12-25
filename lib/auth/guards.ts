import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  ADMIN_ROLES,
  DELIVERY_AND_SERVICE_ROLES,
  KITCHEN_ROLES,
  MANAGEMENT_ROLES,
  UserRole,
  getRoleLandingPage,
  isValidAdminRole,
} from '@/lib/auth/roles';

export interface AdminSessionProfile {
  userId: string;
  role: UserRole;
  isActive: boolean;
  fullName: string | null;
  email: string | null;
}

/**
 * Deduplicated per-request lookup of the current authenticated user and active staff profile.
 */
export const getCurrentAdminProfile = cache(async (): Promise<AdminSessionProfile | null> => {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role, is_active, full_name, email')
    .eq('id', user.id)
    .single();

  if (profileError || !profile || !profile.is_active || !isValidAdminRole(profile.role)) {
    return null;
  }

  return {
    userId: user.id,
    role: profile.role,
    isActive: true,
    fullName: profile.full_name ?? null,
    email: profile.email ?? user.email ?? null,
  };
});

/**
 * Server Component page guard enforcing authentication, active status, and allowed roles.
 * Redirects unauthenticated/inactive users to /admin/login, and unauthorized active roles
 * to their role-specific default landing page.
 */
export async function requireAdminPageRoles(
  allowedRoles: readonly UserRole[]
): Promise<AdminSessionProfile> {
  const profile = await getCurrentAdminProfile();

  if (!profile) {
    redirect('/admin/login');
  }

  if (!allowedRoles.includes(profile.role)) {
    redirect(getRoleLandingPage(profile.role));
  }

  return profile;
}

/**
 * Shared core helper to authenticate user session, verify profile activity,
 * and assert that the user role belongs to the allowed list (for Server Actions / API routes).
 */
async function requireUserWithRoles(allowedRoles: readonly UserRole[]) {
  const profile = await getCurrentAdminProfile();

  if (!profile) {
    throw new Error('Unauthorized: Authentication required or account inactive');
  }

  if (!allowedRoles.includes(profile.role)) {
    throw new Error('Unauthorized: Insufficient permissions');
  }

  return { userId: profile.userId, role: profile.role };
}

/**
 * Asserts the caller has administrative role (owner or manager).
 * Returns the authenticated user's ID.
 */
export async function validateAdminAccess(): Promise<string> {
  const { userId } = await requireUserWithRoles(MANAGEMENT_ROLES);
  return userId;
}

/**
 * Asserts the caller has delivery/fulfillment role (owner, manager, or staff).
 * Returns the authenticated user's ID.
 */
export async function validateDeliveryAccess(): Promise<string> {
  const { userId } = await requireUserWithRoles(DELIVERY_AND_SERVICE_ROLES);
  return userId;
}

/**
 * Asserts the caller has kitchen role (owner, manager, or kitchen).
 * Returns the authenticated user's ID.
 */
export async function validateKdsAccess(): Promise<string> {
  const { userId } = await requireUserWithRoles(KITCHEN_ROLES);
  return userId;
}

/**
 * Asserts the caller has active team roles (owner, manager, kitchen, or staff).
 * Returns both the user's ID and role name.
 */
export async function validateUserAccess(): Promise<{ userId: string; role: UserRole }> {
  return await requireUserWithRoles(ADMIN_ROLES);
}
