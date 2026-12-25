"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hashActionToken,
  markActionTokenUsedById,
  verifyActionTokenForPreview,
} from "@/lib/email/action-tokens";
import {
  sendReservationConfirmedCustomerEmail,
  sendReservationRejectedCustomerEmail,
} from "@/lib/email/send-reservation-emails";

export async function submitReservationEmailAction(token: string, action: "approve" | "reject") {
  const adminClient = createAdminClient();

  try {
    if (action !== "approve" && action !== "reject") {
      throw new Error("Invalid action.");
    }

    // 1. Preview-verify token BEFORE consuming it
    const tokenRecord = await verifyActionTokenForPreview(token);
    if (tokenRecord.entity_type !== "reservation" || tokenRecord.action !== action) {
      throw new Error("Invalid token scope.");
    }

    // 2. Check current reservation state before consuming token
    const { data: res, error: fetchError } = await adminClient
      .from("reservations")
      .select("id, status")
      .eq("id", tokenRecord.entity_id)
      .single();

    if (fetchError || !res) {
      throw new Error("Reservation not found.");
    }

    if (res.status !== "pending") {
      throw new Error("This request has already been processed.");
    }

    const targetStatus = action === "approve" ? "confirmed" : "rejected";

    // 3. Transaction-safe atomic RPC with atomic fallback
    const { data: rpcResId, error: rpcError } = await adminClient.rpc(
      "process_reservation_email_action",
      {
        p_token_hash: hashActionToken(token),
        p_action: action,
      }
    );

    if (rpcError) {
      const missingRpc =
        rpcError.code === "PGRST202" ||
        /process_reservation_email_action/i.test(rpcError.message || "");

      if (!missingRpc) {
        throw new Error(rpcError.message || "Database update failed.");
      }

      const { data: updatedRes, error: updateError } = await adminClient
        .from("reservations")
        .update({ status: targetStatus, updated_at: new Date().toISOString() })
        .eq("id", res.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();

      if (updateError) {
        throw new Error("Database update failed.");
      }

      if (!updatedRes) {
        throw new Error("This request has already been processed.");
      }

      await markActionTokenUsedById(tokenRecord.id);
    } else if (!rpcResId) {
      throw new Error("This request has already been processed.");
    }

    // 4. Trigger customer notification e-mail strictly once
    // (trg_log_reservation_status_event automatically records reservation_status_events)
    if (action === "approve") {
      await sendReservationConfirmedCustomerEmail(res.id);
    } else {
      await sendReservationRejectedCustomerEmail(res.id);
    }

    // 5. Revalidate caches
    revalidatePath("/[locale]/reservations", "layout");
    revalidatePath("/admin/reservations", "layout");

    return { success: true };
  } catch (err: any) {
    console.error("Reservation email action failed:", err);
    return { success: false, error: err.message || "Action failed." };
  }
}
