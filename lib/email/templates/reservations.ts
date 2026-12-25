import { escapeHtml, escapeHtmlMultiline, sanitizeEmailHeaderText, sanitizeHttpUrl } from "@/lib/security/html";
import { renderEmailLayout, type EmailRestaurantContact } from "./layout";
import "server-only";

export interface ReservationEmailData {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  reservationDate: string;
  reservationTime: string;
  guestsCount: number;
  specialRequests?: string | null;
  tableNumber?: string | null;
  rejectionReason?: string | null;
  cancellationReason?: string | null;
  approveUrl?: string;
  rejectUrl?: string;
  viewUrl?: string;
  referenceCode: string;
  logoUrl?: string;
  lang?: "pl" | "en";
  restaurantContact?: EmailRestaurantContact;
}

/**
 * Helper to render tracking details in reservation emails
 */
function getTrackingSectionHtml(data: ReservationEmailData): string {
  if (!data.referenceCode || !data.viewUrl) return "";

  const isPl = data.lang === "pl";
  const safeRef = escapeHtml(data.referenceCode);
  const safeViewUrl = sanitizeHttpUrl(data.viewUrl);
  return `
    <div style="background-color: #FAF5EC; border: 1px solid #E8DFD1; border-radius: 8px; padding: 20px; margin: 25px 0; text-align: center;">
      <p style="margin: 0 0 10px 0; font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.1em; color: #963D14;">
        ${isPl ? "Śledzenie statusu" : "Status Tracking"}
      </p>
      <p style="margin: 0 0 15px 0; font-size: 13px; color: #5C453B;">
        ${isPl ? "Twój kod referencyjny:" : "Your reference code:"} <br />
        <strong style="font-family: monospace; font-size: 14px; background-color: #F3EBDD; padding: 4px 10px; border-radius: 4px; display: inline-block; margin-top: 6px; border: 1px solid #DFD2BE; color: #2E1913;">#${safeRef}</strong>
      </p>
      <a href="${safeViewUrl}" style="background-color: #BF4A08; color: #FFFFFF; font-weight: bold; font-size: 11px; text-decoration: none; padding: 10px 20px; border-radius: 6px; display: inline-block; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 5px;">
        ${isPl ? "Sprawdź Status Rezerwacji" : "Check Reservation Status"}
      </a>
    </div>
  `;
}

/**
 * Customer email: Reservation request received.
 */
export function getReservationRequestReceivedCustomerTemplate(data: ReservationEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const safeRefHeader = sanitizeEmailHeaderText(data.referenceCode, 32);
  const safeName = escapeHtml(data.customerName);
  const safeDate = escapeHtml(data.reservationDate);
  const safeTime = escapeHtml(data.reservationTime);
  const safeSpecial = escapeHtmlMultiline(data.specialRequests);
  const subject = isPl 
    ? "Otrzymaliśmy Twoją prośbę o rezerwację — Delhi Delicious" 
    : "We received your reservation request — Delhi Delicious";

  const body = `
    <h2>${isPl ? "Prośba o rezerwację stolika" : "Table Reservation Request"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, otrzymaliśmy Twoje zapytanie o rezerwację. Rezerwacja oczekuje obecnie na potwierdzenie przez restaurację. Wyślemy Ci kolejną wiadomość e-mail, gdy tylko zostanie zatwierdzona.` 
        : `Dear ${safeName}, we have received your booking request. Your reservation is currently pending confirmation from our staff. We will send you an email update as soon as it is confirmed.`
    }</p>
    
    <table class="details-table">
      <tr>
        <td class="label">${isPl ? "Data" : "Date"}</td>
        <td class="value">${safeDate}</td>
      </tr>
      <tr>
        <td class="label">${isPl ? "Godzina" : "Time"}</td>
        <td class="value">${safeTime}</td>
      </tr>
      <tr>
        <td class="label">${isPl ? "Liczba gości" : "Guests"}</td>
        <td class="value">${Number(data.guestsCount)}</td>
      </tr>
      ${
        safeSpecial
          ? `<tr><td class="label">${isPl ? "Uwagi" : "Special Requests"}</td><td class="value">${safeSpecial}</td></tr>`
          : ""
      }
    </table>
    
    <p style="font-size: 12px; color: #785E52; font-style: italic;">
      ${
        isPl
          ? "Jeśli chcesz zmienić lub anulować tę rezerwację, skontaktuj się z nami telefonicznie."
          : "If you need to change or cancel this request, please contact us by phone."
      }
    </p>

    ${getTrackingSectionHtml(data)}
  `;

  return { subject: `${subject} #${safeRefHeader}`, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Reservation confirmed.
 */
export function getReservationConfirmedCustomerTemplate(data: ReservationEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const safeRefHeader = sanitizeEmailHeaderText(data.referenceCode, 32);
  const safeName = escapeHtml(data.customerName);
  const safeDate = escapeHtml(data.reservationDate);
  const safeTime = escapeHtml(data.reservationTime);
  const safeTable = escapeHtml(data.tableNumber);
  const subject = isPl 
    ? "Twoja rezerwacja została potwierdzona! — Delhi Delicious" 
    : "Your reservation has been confirmed! — Delhi Delicious";

  const body = `
    <h2>${isPl ? "Rezerwacja Potwierdzona" : "Reservation Confirmed"}</h2>
    <p>${
      isPl 
        ? `Wspaniałe wieści, ${safeName}! Twoja rezerwacja stolika została oficjalnie potwierdzona.` 
        : `Great news, ${safeName}! Your table booking is officially confirmed.`
    }</p>
    
    <table class="details-table">
      <tr>
        <td class="label">${isPl ? "Data" : "Date"}</td>
        <td class="value">${safeDate}</td>
      </tr>
      <tr>
        <td class="label">${isPl ? "Godzina" : "Time"}</td>
        <td class="value">${safeTime}</td>
      </tr>
      <tr>
        <td class="label">${isPl ? "Liczba gości" : "Guests"}</td>
        <td class="value">${Number(data.guestsCount)}</td>
      </tr>
      ${
        safeTable
          ? `<tr><td class="label">${isPl ? "Stolik" : "Table"}</td><td class="value">${safeTable}</td></tr>`
          : ""
      }
    </table>

    <p>${isPl ? "Czekamy na Ciebie w naszej restauracji!" : "We look forward to welcoming you to our restaurant!"}</p>

    ${getTrackingSectionHtml(data)}
  `;

  return { subject: `${subject} #${safeRefHeader}`, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Reservation rejected.
 */
export function getReservationRejectedCustomerTemplate(data: ReservationEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const safeRefHeader = sanitizeEmailHeaderText(data.referenceCode, 32);
  const safeName = escapeHtml(data.customerName);
  const safeReason = escapeHtmlMultiline(data.rejectionReason);
  const subject = isPl 
    ? "Aktualizacja statusu rezerwacji — Delhi Delicious" 
    : "Reservation status update — Delhi Delicious";

  const body = `
    <h2>${isPl ? "Rezerwacja nie może zostać zaakceptowana" : "Reservation Request Update"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, z przykrością informujemy, że nie jesteśmy w stanie zaakceptować Twojej rezerwacji stolika w wybranym terminie.` 
        : `Dear ${safeName}, we regret to inform you that we are unable to accept your table reservation for the requested date and time.`
    }</p>
    
    ${
      safeReason
        ? `<div style="background-color: #FAF5EC; border-left: 4px solid #B83227; padding: 15px; margin: 20px 0; font-size: 13px;">
            <strong>${isPl ? "Powód odmowy / Reason:" : "Reason:"}</strong> ${safeReason}
           </div>`
        : ""
    }

    <p>${
      isPl 
        ? "Zachęcamy do spróbowania innego terminu lub kontaktu telefonicznego w celu dopasowania wolnego stolika." 
        : "Please feel free to try another date/time or contact us directly by phone to find an available spot."
    }</p>

    ${getTrackingSectionHtml(data)}
  `;

  return { subject: `${subject} #${safeRefHeader}`, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Reservation cancelled.
 */
export function getReservationCancelledCustomerTemplate(data: ReservationEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const safeRefHeader = sanitizeEmailHeaderText(data.referenceCode, 32);
  const safeName = escapeHtml(data.customerName);
  const safeDate = escapeHtml(data.reservationDate);
  const safeReason = escapeHtmlMultiline(data.cancellationReason);
  const subject = isPl 
    ? "Twoja rezerwacja została anulowana — Delhi Delicious" 
    : "Your reservation has been cancelled — Delhi Delicious";

  const body = `
    <h2>${isPl ? "Rezerwacja Anulowana" : "Reservation Cancelled"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, Twoja potwierdzona rezerwacja na dzień <strong>${safeDate}</strong> została anulowana.` 
        : `Dear ${safeName}, your confirmed table booking for <strong>${safeDate}</strong> has been cancelled.`
    }</p>
    
    ${
      safeReason
        ? `<div style="background-color: #FAF5EC; border-left: 4px solid #B83227; padding: 15px; margin: 20px 0; font-size: 13px;">
            <strong>${isPl ? "Powód anulowania / Reason:" : "Reason:"}</strong> ${safeReason}
           </div>`
        : ""
    }

    <p>${
      isPl 
        ? "W razie pytań prosimy o kontakt telefoniczny z restauracją." 
        : "If you have any questions, please contact the restaurant directly by phone."
    }</p>

    ${getTrackingSectionHtml(data)}
  `;

  return { subject: `${subject} #${safeRefHeader}`, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Admin email: New reservation request needs action.
 */
export function getReservationNewAdminTemplate(data: ReservationEmailData): { subject: string; html: string } {
  const safeRefHeader = sanitizeEmailHeaderText(data.referenceCode, 32);
  const safeNameHeader = sanitizeEmailHeaderText(data.customerName, 80);
  const safeRefHtml = escapeHtml(data.referenceCode);
  const safeName = escapeHtml(data.customerName);
  const safePhone = escapeHtml(data.customerPhone);
  const safeEmail = escapeHtml(data.customerEmail);
  const safeDate = escapeHtml(data.reservationDate);
  const safeTime = escapeHtml(data.reservationTime);
  const safeSpecial = escapeHtmlMultiline(data.specialRequests);
  const safeApproveUrl = data.approveUrl ? sanitizeHttpUrl(data.approveUrl) : null;
  const safeRejectUrl = data.rejectUrl ? sanitizeHttpUrl(data.rejectUrl) : null;
  const safeViewUrl = data.viewUrl ? sanitizeHttpUrl(data.viewUrl) : null;
  const subject = `[New Reservation] ${safeNameHeader} - ${Number(data.guestsCount)} guests @ ${sanitizeEmailHeaderText(data.reservationDate, 24)} ${sanitizeEmailHeaderText(data.reservationTime, 16)}`;

  const body = `
    <h2>New Reservation Pending #${safeRefHtml}</h2>
    <p>A new reservation request has been submitted and is awaiting your action.</p>
    
    <table class="details-table">
      <tr>
        <td class="label">Customer Name</td>
        <td class="value">${safeName}</td>
      </tr>
      <tr>
        <td class="label">Phone Number</td>
        <td class="value">${safePhone}</td>
      </tr>
      <tr>
        <td class="label">Email Address</td>
        <td class="value">${safeEmail}</td>
      </tr>
      <tr>
        <td class="label">Date</td>
        <td class="value">${safeDate}</td>
      </tr>
      <tr>
        <td class="label">Time</td>
        <td class="value">${safeTime}</td>
      </tr>
      <tr>
        <td class="label">Guests Count</td>
        <td class="value">${Number(data.guestsCount)}</td>
      </tr>
      ${
        safeSpecial
          ? `<tr><td class="label">Notes</td><td class="value">${safeSpecial}</td></tr>`
          : ""
      }
    </table>

    <div style="text-align: center; margin-top: 30px;">
      ${
        safeApproveUrl && safeApproveUrl !== "#"
          ? `<a href="${safeApproveUrl}" class="btn" style="margin-right: 10px;">Approve Booking</a>`
          : ""
      }
      ${
        safeRejectUrl && safeRejectUrl !== "#"
          ? `<a href="${safeRejectUrl}" class="btn btn-danger" style="margin-right: 10px;">Reject Booking</a>`
          : ""
      }
      ${
        safeViewUrl && safeViewUrl !== "#"
          ? `<a href="${safeViewUrl}" class="btn btn-secondary">View in Admin Panel</a>`
          : ""
      }
    </div>
  `;

  return { subject: `${subject} #${safeRefHeader}`, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}
