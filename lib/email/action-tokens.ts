import "server-only";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

function computeHash(token: string): string {
  const secret = process.env.EMAIL_ACTION_TOKEN_SECRET;
  if (!secret) {
    throw new Error("Configuration Error: EMAIL_ACTION_TOKEN_SECRET is not configured.");
  }
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

/**
 * Creates a cryptographically secure token, hashes it, stores it in the DB,
 * and returns the raw token to be embedded in email URLs.
 */
export async function createAdminActionToken(
  entityType: "reservation" | "order",
  entityId: string,
  action: "approve" | "reject",
  adminEmail?: string
): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = computeHash(rawToken);
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours expiration

  const adminClient = createAdminClient();
  const { error } = await adminClient
    .from("email_action_tokens")
    .insert({
      token_hash: tokenHash,
      entity_type: entityType,
      entity_id: entityId,
      action,
      admin_email: adminEmail || null,
      expires_at: expiresAt.toISOString(),
      metadata: {}
    });

  if (error) {
    console.error("Failed to insert email action token:", error);
    throw new Error("Could not generate secure email action link.");
  }

  return rawToken;
}

export function hashActionToken(token: string): string {
  return computeHash(token);
}

/**
 * Verifies a token without consuming it. Used to render the confirmation page preview
 * and validate prerequisites before executing the atomic confirmation mutation.
 */
export async function verifyActionTokenForPreview(token: string) {
  if (!token) {
    throw new Error("This action link was already used or expired.");
  }

  const tokenHash = computeHash(token);
  const adminClient = createAdminClient();

  const { data: tokenRecord, error } = await adminClient
    .from("email_action_tokens")
    .select("id, entity_type, entity_id, action, expires_at, used_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !tokenRecord) {
    throw new Error("This action link was already used or expired.");
  }

  if (tokenRecord.used_at) {
    throw new Error("This action link was already used or expired.");
  }

  const now = new Date();
  const expiresAt = new Date(tokenRecord.expires_at);
  if (expiresAt < now) {
    throw new Error("This action link was already used or expired.");
  }

  return tokenRecord;
}

/**
 * Atomically marks a verified token ID as used only if it is still unused and unexpired.
 */
export async function markActionTokenUsedById(tokenId: string, userId?: string) {
  const adminClient = createAdminClient();
  const nowIso = new Date().toISOString();

  const { data: updatedRecord, error: updateError } = await adminClient
    .from("email_action_tokens")
    .update({
      used_at: nowIso,
      used_by: userId || null,
    })
    .eq("id", tokenId)
    .is("used_at", null)
    .gte("expires_at", nowIso)
    .select("id, entity_type, entity_id, action, used_at")
    .maybeSingle();

  if (updateError || !updatedRecord) {
    throw new Error("This action link was already used or expired.");
  }

  return updatedRecord;
}

/**
 * Consumes the token by marking it as used. Prefer transactional validation + conditional update first.
 */
export async function consumeActionTokenForConfirmation(token: string, userId?: string) {
  const tokenRecord = await verifyActionTokenForPreview(token);
  return markActionTokenUsedById(tokenRecord.id, userId);
}
