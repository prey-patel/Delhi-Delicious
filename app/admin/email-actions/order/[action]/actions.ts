"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hashActionToken,
  markActionTokenUsedById,
  verifyActionTokenForPreview,
} from "@/lib/email/action-tokens";
import {
  sendOrderApprovedCustomerEmail,
  sendOrderRejectedCustomerEmail,
} from "@/lib/email/send-order-emails";

export async function submitOrderEmailAction(
  token: string,
  action: "approve" | "reject",
  etaMinutes?: number,
  rejectionReason?: string
) {
  const adminClient = createAdminClient();

  try {
    if (action !== "approve" && action !== "reject") {
      throw new Error("Invalid action.");
    }

    // 1. Validate inputs BEFORE consuming the token
    let cleanEta: number | null = null;
    if (action === "approve") {
      if (
        typeof etaMinutes !== "number" ||
        !Number.isInteger(etaMinutes) ||
        etaMinutes < 1 ||
        etaMinutes > 360
      ) {
        throw new Error("Please select a valid estimated duration (between 1 and 360 minutes).");
      }
      cleanEta = etaMinutes;
    }

    const cleanReason =
      action === "reject" && rejectionReason
        ? rejectionReason.replace(/<[^>]*>/g, "").trim().slice(0, 500) || null
        : null;

    // 2. Preview-verify token without consuming it yet
    const tokenRecord = await verifyActionTokenForPreview(token);
    if (tokenRecord.entity_type !== "order" || tokenRecord.action !== action) {
      throw new Error("Invalid token scope.");
    }

    // 3. Check order state before consuming token
    const { data: order, error: fetchError } = await adminClient
      .from("orders")
      .select("id, status")
      .eq("id", tokenRecord.entity_id)
      .single();

    if (fetchError || !order) {
      throw new Error("Order not found.");
    }

    if (order.status !== "pending") {
      throw new Error("This request has already been processed.");
    }

    // 4. Execute transactional RPC when available, or atomic conditional update + delayed token consumption
    const { data: rpcOrderId, error: rpcError } = await adminClient.rpc(
      "process_order_email_action",
      {
        p_token_hash: hashActionToken(token),
        p_action: action,
        p_eta_minutes: cleanEta,
        p_rejection_reason: cleanReason,
      }
    );

    if (rpcError) {
      const missingRpc =
        rpcError.code === "PGRST202" ||
        /process_order_email_action/i.test(rpcError.message || "");

      if (!missingRpc) {
        throw new Error(rpcError.message || "Database update failed.");
      }

      // Pre-migration safe atomic fallback: update order conditionally first, then consume token.
      const now = new Date();
      const updatePayload: Record<string, any> = {
        updated_at: now.toISOString(),
        status: action === "approve" ? "approved" : "rejected",
      };
      if (action === "approve" && cleanEta !== null) {
        updatePayload.estimated_time = new Date(now.getTime() + cleanEta * 60000).toISOString();
        updatePayload.approved_at = now.toISOString();
      } else if (cleanReason) {
        updatePayload.rejection_reason = cleanReason;
      }

      const { data: updatedOrder, error: updateError } = await adminClient
        .from("orders")
        .update(updatePayload)
        .eq("id", order.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();

      if (updateError) {
        console.error("Failed to update order status:", updateError);
        throw new Error("Database update failed.");
      }

      if (!updatedOrder) {
        throw new Error("This request has already been processed.");
      }

      // Only consume the token AFTER the pending->approved/rejected transition succeeded
      await markActionTokenUsedById(tokenRecord.id);
    } else if (!rpcOrderId) {
      throw new Error("This request has already been processed.");
    }

    // 5. Note: trg_log_order_status_event automatically logs order_status_events on status change.
    // Send customer notifications + KDS push strictly once after winning the atomic update.
    if (action === "approve") {
      await sendOrderApprovedCustomerEmail(order.id);

      try {
        const push = await import("@/lib/push/dispatch-order-push");
        await push.dispatchOrderAcknowledged?.(order.id, ["pending-admin"]);
        await push.dispatchOrderPush?.(order.id, "approved-kds");
      } catch (pushErr) {
        console.error("Failed to dispatch approved order push alert from email action:", pushErr);
      }
    } else {
      await sendOrderRejectedCustomerEmail(order.id);
      try {
        const push = await import("@/lib/push/dispatch-order-push");
        await push.dispatchOrderAcknowledged?.(order.id, ["pending-admin"]);
      } catch {
        // Optional push acknowledgement
      }
    }

    // 6. Revalidate customer, orders, and kitchen caches
    revalidatePath("/[locale]/order/status", "layout");
    revalidatePath("/admin/orders", "layout");
    revalidatePath("/admin/kds", "layout");

    return { success: true };
  } catch (err: any) {
    console.error("Order email action failed:", err);
    return { success: false, error: err.message || "Action failed." };
  }
}
