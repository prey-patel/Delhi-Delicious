import { restaurant } from "@/config/restaurant";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmailViaBrevo } from "./brevo";
import { createAdminActionToken } from "./action-tokens";
import {
  getReservationRequestReceivedCustomerTemplate,
  getReservationConfirmedCustomerTemplate,
  getReservationRejectedCustomerTemplate,
  getReservationCancelledCustomerTemplate,
  getReservationNewAdminTemplate
} from "./templates/reservations";
import { formatWarsawDateTime, formatWarsawTime } from "@/lib/time/warsaw";
import { getCanonicalAppUrl } from "@/lib/seo/site-url";

async function getBaseUrl(): Promise<string> {
  return getCanonicalAppUrl();
}

const EMAIL_ENABLED = process.env.EMAIL_ENABLED === "true";

interface RestaurantContactDetails {
  name: string;
  address: string;
  phone: string;
  email: string;
}

async function getRestaurantContactDetails(adminClient: any): Promise<RestaurantContactDetails> {
  const defaultDetails = {
    name: restaurant.name,
    address: restaurant.address,
    phone: "+48 739 683 485",
    email: restaurant.email
  };

  try {
    const { data, error } = await adminClient
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "restaurant_name",
        "restaurant_address",
        "restaurant_postal_code",
        "restaurant_city",
        "restaurant_country",
        "restaurant_phone",
        "restaurant_email"
      ]);

    if (error || !data) return defaultDetails;

    const settings: Record<string, string> = {};
    data.forEach((item: any) => {
      settings[item.key] = String(item.value);
    });

    const name = settings.restaurant_name || defaultDetails.name;
    
    // Format address
    let address = defaultDetails.address;
    if (settings.restaurant_address) {
      const parts = [
        settings.restaurant_address,
        [settings.restaurant_postal_code, settings.restaurant_city].filter(Boolean).join(" "),
        settings.restaurant_country
      ].filter(Boolean);
      if (parts.length > 0) {
        address = parts.join(", ");
      }
    }

    // Format phone
    let phone = defaultDetails.phone;
    if (settings.restaurant_phone) {
      phone = settings.restaurant_phone.startsWith("+") 
        ? settings.restaurant_phone 
        : `+48 ${settings.restaurant_phone.replace(/\s+/g, '')}`;
    }

    const email = settings.restaurant_email || defaultDetails.email;

    return { name, address, phone, email };
  } catch (err) {
    console.error("Error fetching restaurant contact details for email templates");
    return defaultDetails;
  }
}


function getLanguageFromNotes(notes: string | null): "pl" | "en" {
  if (!notes) return "pl";
  if (notes.includes("Language: en")) return "en";
  return "pl";
}

/**
 * Checks if a matching email log already exists to enforce idempotency.
 */
async function isEmailAlreadySent(
  adminClient: any,
  entityId: string,
  templateKey: string,
  recipientEmail: string
): Promise<boolean> {
  const { data, error } = await adminClient
    .from("email_logs")
    .select("id")
    .eq("entity_type", "reservation")
    .eq("entity_id", entityId)
    .eq("template_key", templateKey)
    .eq("recipient_email", recipientEmail)
    .in("status", ["sent", "skipped", "queued"])
    .maybeSingle();

  if (error) {
    console.error("Email deduplication check failed", error.code);
    return true;
  }
  return !!data;
}

/**
 * Creates an initial email log record in the database.
 */
async function createEmailLog(
  adminClient: any,
  entityId: string,
  recipientEmail: string,
  recipientType: "customer" | "admin",
  templateKey: string,
  subject: string,
  status: "queued" | "skipped" | "failed"
) {
  const { data, error } = await adminClient
    .from("email_logs")
    .insert({
      entity_type: "reservation",
      entity_id: entityId,
      recipient_email: recipientEmail,
      recipient_type: recipientType,
      template_key: templateKey,
      subject,
      status,
      metadata: {}
    })
    .select("id")
    .single();

  if (error) {
    if (error.code !== "23505") console.error("Email claim failed", error.code);
    return null;
  }
  return data.id;
}

/**
 * Updates an email log record with the final dispatch status.
 */
async function updateEmailLog(
  adminClient: any,
  logId: string,
  status: "sent" | "failed",
  messageId?: string,
  errorMessage?: string
) {
  const { error } = await adminClient
    .from("email_logs")
    .update({
      status,
      brevo_message_id: messageId || null,
      error_message: errorMessage || null,
      sent_at: status === "sent" ? new Date().toISOString() : null
    })
    .eq("id", logId);
  if (error) console.error("Email acknowledgement write failed", error.code);
}

/**
 * Orchestrator: Send reservation request received email to customer.
 */
export async function sendReservationRequestReceivedCustomerEmail(reservationId: string) {
  const adminClient = createAdminClient();
  const templateKey = "reservation_request_received_customer";

  try {
    const { data: res, error } = await adminClient
      .from("reservations")
      .select("id, reference_code, token, customer_name, customer_phone, customer_email, reservation_start_at, guests_count, customer_notes, admin_notes")
      .eq("id", reservationId)
      .single();

    if (error || !res || !res.customer_email) return;

    if (await isEmailAlreadySent(adminClient, reservationId, templateKey, res.customer_email)) {
      return;
    }

    const lang = getLanguageFromNotes(res.admin_notes);
    const restaurantContact = await getRestaurantContactDetails(adminClient);
    const baseUrl = await getBaseUrl();
    const { subject, html } = getReservationRequestReceivedCustomerTemplate({
      customerName: res.customer_name,
      customerPhone: res.customer_phone,
      customerEmail: res.customer_email,
      reservationDate: formatWarsawDateTime(res.reservation_start_at).slice(0, 10),
      reservationTime: formatWarsawTime(res.reservation_start_at),
      guestsCount: res.guests_count,
      specialRequests: res.customer_notes,
      referenceCode: res.reference_code,
      viewUrl: `${baseUrl}/${lang}/reservations/status?id=${res.id}&token=${res.token}`,
      logoUrl: `${baseUrl}/images/logo.png`,
      lang,
      restaurantContact
    });

    const initialStatus = EMAIL_ENABLED ? "queued" : "skipped";
    const logId = await createEmailLog(adminClient, reservationId, res.customer_email, "customer", templateKey, subject, initialStatus);

    if (!logId || !EMAIL_ENABLED) return;

    const result = await sendEmailViaBrevo({
      toEmail: res.customer_email,
      toName: res.customer_name,
      subject,
      htmlContent: html
    });

    if (result.success) {
      await updateEmailLog(adminClient, logId, "sent", result.messageId);
    } else {
      await updateEmailLog(adminClient, logId, "failed", undefined, result.errorMessage);
    }
  } catch (err: any) {
    console.error("Error sending reservation customer pending email");
  }
}

/**
 * Orchestrator: Send new reservation request alert email to admin.
 */
export async function sendReservationNewAdminEmail(reservationId: string) {
  const adminClient = createAdminClient();
  const templateKey = "reservation_new_admin";
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL;

  if (!adminEmail) {
    console.warn("ADMIN_NOTIFICATION_EMAIL is not configured. Skipping admin alert email.");
    return;
  }

  try {
    const { data: res, error } = await adminClient
      .from("reservations")
      .select("id, reference_code, customer_name, customer_phone, customer_email, reservation_start_at, guests_count, customer_notes")
      .eq("id", reservationId)
      .single();

    if (error || !res) return;

    if (await isEmailAlreadySent(adminClient, reservationId, templateKey, adminEmail)) {
      return;
    }

    // Generate secure email actions
    const approveToken = await createAdminActionToken("reservation", reservationId, "approve", adminEmail);
    const rejectToken = await createAdminActionToken("reservation", reservationId, "reject", adminEmail);

    const baseUrl = await getBaseUrl();
    const approveUrl = `${baseUrl}/admin/email-actions/reservation/approve?token=${approveToken}`;
    const rejectUrl = `${baseUrl}/admin/email-actions/reservation/reject?token=${rejectToken}`;
    const viewUrl = `${baseUrl}/admin/reservations`;

    const restaurantContact = await getRestaurantContactDetails(adminClient);
    const { subject, html } = getReservationNewAdminTemplate({
      referenceCode: res.reference_code,
      customerName: res.customer_name,
      customerPhone: res.customer_phone,
      customerEmail: res.customer_email || "N/A",
      reservationDate: formatWarsawDateTime(res.reservation_start_at).slice(0, 10),
      reservationTime: formatWarsawTime(res.reservation_start_at),
      guestsCount: res.guests_count,
      specialRequests: res.customer_notes,
      approveUrl,
      rejectUrl,
      viewUrl,
      logoUrl: `${baseUrl}/images/logo.png`,
      restaurantContact
    });

    const initialStatus = EMAIL_ENABLED ? "queued" : "skipped";
    const logId = await createEmailLog(adminClient, reservationId, adminEmail, "admin", templateKey, subject, initialStatus);

    if (!logId || !EMAIL_ENABLED) return;

    const result = await sendEmailViaBrevo({
      toEmail: adminEmail,
      toName: "Delhi Delicious Admin",
      subject,
      htmlContent: html
    });

    if (result.success) {
      await updateEmailLog(adminClient, logId, "sent", result.messageId);
    } else {
      await updateEmailLog(adminClient, logId, "failed", undefined, result.errorMessage);
    }
  } catch (err: any) {
    console.error("Error sending reservation admin new email");
  }
}

/**
 * Orchestrator: Send reservation confirmed email to customer.
 */
export async function sendReservationConfirmedCustomerEmail(reservationId: string) {
  const adminClient = createAdminClient();
  const templateKey = "reservation_confirmed_customer";

  try {
    const { data: res, error } = await adminClient
      .from("reservations")
      .select("id, reference_code, token, customer_name, customer_phone, customer_email, reservation_start_at, guests_count, admin_notes, dining_tables(table_number)")
      .eq("id", reservationId)
      .single();

    if (error || !res || !res.customer_email) return;

    if (await isEmailAlreadySent(adminClient, reservationId, templateKey, res.customer_email)) {
      return;
    }

    const diningTable = Array.isArray(res.dining_tables) ? res.dining_tables[0] : res.dining_tables;
    const tableNum = diningTable ? String(diningTable.table_number) : null;
    const lang = getLanguageFromNotes(res.admin_notes);
    const restaurantContact = await getRestaurantContactDetails(adminClient);
    const baseUrl = await getBaseUrl();
    const { subject, html } = getReservationConfirmedCustomerTemplate({
      customerName: res.customer_name,
      customerPhone: res.customer_phone,
      customerEmail: res.customer_email,
      reservationDate: formatWarsawDateTime(res.reservation_start_at).slice(0, 10),
      reservationTime: formatWarsawTime(res.reservation_start_at),
      guestsCount: res.guests_count,
      tableNumber: tableNum,
      referenceCode: res.reference_code,
      viewUrl: `${baseUrl}/${lang}/reservations/status?id=${res.id}&token=${res.token}`,
      logoUrl: `${baseUrl}/images/logo.png`,
      lang,
      restaurantContact
    });

    const initialStatus = EMAIL_ENABLED ? "queued" : "skipped";
    const logId = await createEmailLog(adminClient, reservationId, res.customer_email, "customer", templateKey, subject, initialStatus);

    if (!logId || !EMAIL_ENABLED) return;

    const result = await sendEmailViaBrevo({
      toEmail: res.customer_email,
      toName: res.customer_name,
      subject,
      htmlContent: html
    });

    if (result.success) {
      await updateEmailLog(adminClient, logId, "sent", result.messageId);
    } else {
      await updateEmailLog(adminClient, logId, "failed", undefined, result.errorMessage);
    }
  } catch (err: any) {
    console.error("Error sending reservation customer confirmed email");
  }
}

/**
 * Orchestrator: Send reservation rejected email to customer.
 */
export async function sendReservationRejectedCustomerEmail(reservationId: string) {
  const adminClient = createAdminClient();
  const templateKey = "reservation_rejected_customer";

  try {
    const { data: res, error } = await adminClient
      .from("reservations")
      .select("id, reference_code, token, customer_name, customer_phone, customer_email, reservation_start_at, guests_count, rejection_reason, admin_notes")
      .eq("id", reservationId)
      .single();

    if (error || !res || !res.customer_email) return;

    if (await isEmailAlreadySent(adminClient, reservationId, templateKey, res.customer_email)) {
      return;
    }

    const lang = getLanguageFromNotes(res.admin_notes);
    const restaurantContact = await getRestaurantContactDetails(adminClient);
    const baseUrl = await getBaseUrl();
    const { subject, html } = getReservationRejectedCustomerTemplate({
      customerName: res.customer_name,
      customerPhone: res.customer_phone,
      customerEmail: res.customer_email,
      reservationDate: formatWarsawDateTime(res.reservation_start_at).slice(0, 10),
      reservationTime: formatWarsawTime(res.reservation_start_at),
      guestsCount: res.guests_count,
      rejectionReason: res.rejection_reason,
      referenceCode: res.reference_code,
      viewUrl: `${baseUrl}/${lang}/reservations/status?id=${res.id}&token=${res.token}`,
      logoUrl: `${baseUrl}/images/logo.png`,
      lang,
      restaurantContact
    });

    const initialStatus = EMAIL_ENABLED ? "queued" : "skipped";
    const logId = await createEmailLog(adminClient, reservationId, res.customer_email, "customer", templateKey, subject, initialStatus);

    if (!logId || !EMAIL_ENABLED) return;

    const result = await sendEmailViaBrevo({
      toEmail: res.customer_email,
      toName: res.customer_name,
      subject,
      htmlContent: html
    });

    if (result.success) {
      await updateEmailLog(adminClient, logId, "sent", result.messageId);
    } else {
      await updateEmailLog(adminClient, logId, "failed", undefined, result.errorMessage);
    }
  } catch (err: any) {
    console.error("Error sending reservation customer rejected email");
  }
}

/**
 * Orchestrator: Send reservation cancelled email to customer.
 */
export async function sendReservationCancelledCustomerEmail(reservationId: string) {
  const adminClient = createAdminClient();
  const templateKey = "reservation_cancelled_customer";

  try {
    const { data: res, error } = await adminClient
      .from("reservations")
      .select("id, reference_code, token, customer_name, customer_phone, customer_email, reservation_start_at, guests_count, cancellation_reason, admin_notes")
      .eq("id", reservationId)
      .single();

    if (error || !res || !res.customer_email) return;

    if (await isEmailAlreadySent(adminClient, reservationId, templateKey, res.customer_email)) {
      return;
    }

    const lang = getLanguageFromNotes(res.admin_notes);
    const restaurantContact = await getRestaurantContactDetails(adminClient);
    const baseUrl = await getBaseUrl();
    const { subject, html } = getReservationCancelledCustomerTemplate({
      customerName: res.customer_name,
      customerPhone: res.customer_phone,
      customerEmail: res.customer_email,
      reservationDate: formatWarsawDateTime(res.reservation_start_at).slice(0, 10),
      reservationTime: formatWarsawTime(res.reservation_start_at),
      guestsCount: res.guests_count,
      cancellationReason: res.cancellation_reason,
      referenceCode: res.reference_code,
      viewUrl: `${baseUrl}/${lang}/reservations/status?id=${res.id}&token=${res.token}`,
      logoUrl: `${baseUrl}/images/logo.png`,
      lang,
      restaurantContact
    });

    const initialStatus = EMAIL_ENABLED ? "queued" : "skipped";
    const logId = await createEmailLog(adminClient, reservationId, res.customer_email, "customer", templateKey, subject, initialStatus);

    if (!logId || !EMAIL_ENABLED) return;

    const result = await sendEmailViaBrevo({
      toEmail: res.customer_email,
      toName: res.customer_name,
      subject,
      htmlContent: html
    });

    if (result.success) {
      await updateEmailLog(adminClient, logId, "sent", result.messageId);
    } else {
      await updateEmailLog(adminClient, logId, "failed", undefined, result.errorMessage);
    }
  } catch (err: any) {
    console.error("Error sending reservation customer cancelled email");
  }
}
