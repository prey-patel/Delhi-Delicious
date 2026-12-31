import { restaurant } from "@/config/restaurant";
import { escapeHtml, escapeHtmlMultiline, sanitizeEmailHeaderText, sanitizeHttpUrl } from "@/lib/security/html";
import { renderEmailLayout, type EmailRestaurantContact } from "./layout";
import "server-only";

export interface OrderItemEmailData {
  name: string;
  quantity: number;
  totalPrice: number; // in PLN
}

export interface OrderEmailData {
  referenceCode: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  orderType: "delivery" | "takeaway" | "dine_in";
  paymentMethod: string;
  deliveryAddressSummary?: string | null;
  items: OrderItemEmailData[];
  subtotal: number;
  packagingTotal: number;
  deliveryFee: number;
  discountTotal?:number;
  totalAmount: number;
  customerNotes?: string | null;
  etaMinutes?: number | null;
  rejectionReason?: string | null;
  approveUrl?: string;
  rejectUrl?: string;
  viewUrl?: string;
  repeatUrl?: string;
  logoUrl?: string;
  lang?: "pl" | "en";
  restaurantContact?: EmailRestaurantContact;
}

/**
 * Helper to render payment method label.
 */
function getPaymentMethodLabel(method: string, lang: "pl" | "en"): string {
  const isPl = lang === "pl";
  switch (method) {
    case "cash_on_delivery":
      return isPl ? "Gotówka przy odbiorze" : "Cash on delivery";
    case "cash_on_pickup":
      return isPl ? "Gotówka przy odbiorze osobistym" : "Cash on pickup";
    case "cash_at_table":
      return isPl ? "Gotówka przy stoliku" : "Cash at table";
    case "card_on_delivery":
      return isPl ? "Karta przy odbiorze" : "Card on delivery";
    case "card_on_pickup":
      return isPl ? "Karta przy odbiorze osobistym" : "Card on pickup";
    case "card_at_table":
      return isPl ? "Karta przy stoliku" : "Card at table";
    default:
      return escapeHtml(method);
  }
}

/**
 * Helper to render order items table.
 */
function renderItemsTable(items: OrderItemEmailData[], lang: "pl" | "en"): string {
  const isPl = lang === "pl";
  return `
    <table class="items-list">
      <thead>
        <tr style="background-color: #963D14; color: #FFFFFF;">
          <th style="background-color: #963D14; color: #FFFFFF;">${isPl ? "Danie" : "Dish"}</th>
          <th style="background-color: #963D14; color: #FFFFFF; text-align: center; width: 80px;">${isPl ? "Ilość" : "Qty"}</th>
          <th style="background-color: #963D14; color: #FFFFFF; text-align: right; width: 100px;">${isPl ? "Suma" : "Total"}</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map(
            (item) => `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td style="text-align: center;">${Number(item.quantity)}</td>
            <td style="text-align: right; font-weight: bold;">${Number(item.totalPrice).toFixed(2)} zł</td>
          </tr>
        `
          )
          .join("")}
      </tbody>
    </table>
  `;
}

/**
 * Helper to render pricing totals.
 */
function renderPricingSummary(data: OrderEmailData, lang: "pl" | "en"): string {
  const isPl = lang === "pl";
  return `
    <table class="pricing-summary">
      <tr>
        <td style="color: #785E52;">Subtotal:</td>
        <td style="text-align: right; font-weight: 500;">${Number(data.subtotal).toFixed(2)} zł</td>
      </tr>
      <tr>
        <td style="color: #785E52;">${isPl ? "Opakowania" : "Packaging"}:</td>
        <td style="text-align: right; font-weight: 500;">${Number(data.packagingTotal).toFixed(2)} zł</td>
      </tr>
      ${
        data.orderType === "delivery"
          ? `<tr>
              <td style="color: #785E52;">${isPl ? "Dostawa" : "Delivery"}:</td>
              <td style="text-align: right; font-weight: 500;">${Number(data.deliveryFee).toFixed(2)} zł</td>
             </tr>`
          : ""
      }
      ${data.discountTotal ? `<tr><td>${isPl?"Rabat":"Discount"}</td><td style="text-align:right">−${data.discountTotal.toFixed(2)} zł</td></tr>` : ""}
      <tr class="total-row">
        <td>Total:</td>
        <td style="text-align: right; color: #963D14;">${Number(data.totalAmount).toFixed(2)} zł</td>
      </tr>
    </table>
  `;
}

function getOrderTrackingSectionHtml(data: OrderEmailData): string {
  if (!data.referenceCode || !data.viewUrl) return "";

  const isPl = data.lang === "pl";
  const shortId = escapeHtml(data.referenceCode);
  const safeViewUrl = sanitizeHttpUrl(data.viewUrl);
  return `
    <div style="background-color: #FAF5EC; border: 1px solid #E8DFD1; border-radius: 8px; padding: 20px; margin: 25px 0; text-align: center;">
      <p style="margin: 0 0 10px 0; font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.1em; color: #963D14;">
        ${isPl ? "Śledzenie statusu zamówienia" : "Order Status Tracking"}
      </p>
      <p style="margin: 0 0 15px 0; font-size: 13px; color: #5C453B;">
        ${isPl ? "Twój kod referencyjny:" : "Your reference code:"} <br />
        <strong style="font-family: monospace; font-size: 14px; background-color: #F3EBDD; padding: 4px 10px; border-radius: 4px; display: inline-block; margin-top: 6px; border: 1px solid #DFD2BE; color: #2E1913;">#${shortId}</strong>
      </p>
      <a href="${safeViewUrl}" style="background-color: #BF4A08; color: #FFFFFF; font-weight: bold; font-size: 11px; text-decoration: none; padding: 10px 20px; border-radius: 6px; display: inline-block; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 5px;">
        ${isPl ? "Sprawdź Status Zamówienia" : "Check Order Status"}
      </a>
    </div>
  `;
}

/**
 * Customer email: Order request received.
 */
export function getOrderRequestReceivedCustomerTemplate(data: OrderEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const shortId = sanitizeEmailHeaderText(data.referenceCode, 32);
  const shortIdHtml = escapeHtml(data.referenceCode);
  const safeName = escapeHtml(data.customerName);
  const safeAddr = escapeHtml(data.deliveryAddressSummary);
  const safeRepeatUrl = data.repeatUrl ? sanitizeHttpUrl(data.repeatUrl) : null;
  const subject = isPl 
    ? `Otrzymaliśmy Twoje zamówienie #${shortId} — Delhi Delicious` 
    : `We received your order #${shortId} — Delhi Delicious`;

  const body = `
    <h2>${isPl ? "Potwierdzenie Otrzymania Zamówienia" : "Order Request Received"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, dziękujemy za złożenie zamówienia. Otrzymaliśmy Twoją prośbę (ID: #${shortIdHtml}) i oczekuje ona na potwierdzenie przez kuchnię.` 
        : `Dear ${safeName}, thank you for your order. We have received your order request (ID: #${shortIdHtml}) and it is currently awaiting validation from our kitchen.`
    }</p>
    
    <table class="details-table">
      <tr>
        <td class="label">${isPl ? "Typ zamówienia" : "Type"}</td>
        <td class="value">${data.orderType === "delivery" ? (isPl ? "Dostawa" : "Delivery") : data.orderType === "dine_in" ? (isPl ? "Przy stoliku" : "Dine-in") : (isPl ? "Na wynos" : "Takeaway")}</td>
      </tr>
      <tr>
        <td class="label">${isPl ? "Płatność" : "Payment"}</td>
        <td class="value">${getPaymentMethodLabel(data.paymentMethod, data.lang || "pl")}</td>
      </tr>
      ${
        data.orderType === "delivery" && data.deliveryAddressSummary
          ? `<tr><td class="label">${isPl ? "Adres dostawy" : "Address"}</td><td class="value">${safeAddr}</td></tr>`
          : ""
      }
    </table>

    <h3>${isPl ? "Podsumowanie zamówienia" : "Order Details"}</h3>
    ${renderItemsTable(data.items, data.lang || "pl")}
    ${renderPricingSummary(data, data.lang || "pl")}
    ${getOrderTrackingSectionHtml(data)}
    ${safeRepeatUrl && safeRepeatUrl !== "#" ? `<p style="text-align:center"><a style="display:inline-block;background:#963d14;color:#fff;padding:12px 20px;border-radius:28px" href="${safeRepeatUrl}">${isPl ? "Zamów ponownie" : "Order again"}</a></p>` : ""}
  `;

  return { subject, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Order approved.
 */
export function getOrderApprovedCustomerTemplate(data: OrderEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const shortId = sanitizeEmailHeaderText(data.referenceCode, 32);
  const shortIdHtml = escapeHtml(data.referenceCode);
  const safeName = escapeHtml(data.customerName);
  const safeAddr = escapeHtml(data.deliveryAddressSummary);
  const pickupAddr = escapeHtml(data.restaurantContact?.address || restaurant.address);
  const subject = isPl 
    ? `Twoje zamówienie #${shortId} zostało zaakceptowane! — Delhi Delicious` 
    : `Your order #${shortId} has been approved! — Delhi Delicious`;

  const etaText = data.etaMinutes
    ? (isPl ? `Szacowany czas: <strong>${Number(data.etaMinutes)} minut</strong>` : `Estimated duration: <strong>${Number(data.etaMinutes)} minutes</strong>`)
    : "";

  const instructions = data.orderType === "takeaway"
    ? (isPl 
        ? `Twoje dania są przygotowywane. Zapraszamy po odbiór osobisty w restauracji: ${pickupAddr}.` 
        : `Your dishes are being prepared. Please pick up your order at our restaurant: ${pickupAddr}.`)
    : (isPl
        ? `Twoje zamówienie jest przygotowywane i zostanie dostarczone na adres: <strong>${safeAddr}</strong>.`
        : `Your order is in preparation and will be delivered to: <strong>${safeAddr}</strong>.`);

  const body = `
    <h2>${isPl ? "Zamówienie Zaakceptowane!" : "Order Confirmed!"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, Twoje zamówienie #${shortIdHtml} zostało zaakceptowane i przekazane do kuchni.` 
        : `Dear ${safeName}, your order #${shortIdHtml} has been validated and is now being prepared.`
    }</p>

    <div style="background-color: #FAF5EC; border-left: 4px solid #BF4A08; padding: 15px; margin: 20px 0; font-size: 14px;">
      ${etaText ? `<p style="margin: 0 0 10px 0;">${etaText}</p>` : ""}
      <p style="margin: 0;">${instructions}</p>
    </div>

    <h3>${isPl ? "Zamówione pozycje" : "Items Ordered"}</h3>
    ${renderItemsTable(data.items, data.lang || "pl")}
    ${renderPricingSummary(data, data.lang || "pl")}
    ${getOrderTrackingSectionHtml(data)}
  `;

  return { subject, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Order rejected.
 */
export function getOrderRejectedCustomerTemplate(data: OrderEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const shortId = sanitizeEmailHeaderText(data.referenceCode, 32);
  const shortIdHtml = escapeHtml(data.referenceCode);
  const safeName = escapeHtml(data.customerName);
  const safeReason = escapeHtmlMultiline(data.rejectionReason);
  const subject = isPl 
    ? `Zamówienie #${shortId} nie zostało zaakceptowane — Delhi Delicious` 
    : `Order #${shortId} could not be accepted — Delhi Delicious`;

  const body = `
    <h2>${isPl ? "Anulowanie Zamówienia" : "Order Cancellation Update"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, z przykrością informujemy, że restauracja nie jest w stanie zrealizować Twojego zamówienia #${shortIdHtml} w wybranym czasie.` 
        : `Dear ${safeName}, we regret to inform you that the restaurant cannot fulfill your order #${shortIdHtml} at this moment.`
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
        ? "Środki nie zostały pobrane, a płatność (jeśli dotyczy) została anulowana. Zapraszamy do kontaktu telefonicznego w celu wyjaśnienia szczegółów." 
        : "Any pending charge/authorization has been cancelled. Please contact us directly by phone if you need further assistance."
    }</p>
    ${getOrderTrackingSectionHtml(data)}
  `;

  return { subject, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Takeaway ready for pickup.
 */
export function getOrderReadyForPickupCustomerTemplate(data: OrderEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const shortId = sanitizeEmailHeaderText(data.referenceCode, 32);
  const shortIdHtml = escapeHtml(data.referenceCode);
  const safeName = escapeHtml(data.customerName);
  const pickupAddr = escapeHtml(data.restaurantContact?.address || restaurant.address);
  const pickupPhone = escapeHtml(data.restaurantContact?.phone || restaurant.phone || "+48 739 683 485");
  const subject = isPl 
    ? `Twoje zamówienie #${shortId} jest gotowe do odbioru! — Delhi Delicious` 
    : `Your order #${shortId} is ready for pickup! — Delhi Delicious`;

  const body = `
    <h2>${isPl ? "Zamówienie Gotowe do Odbioru" : "Order Ready for Pickup"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, Twoje zamówienie #${shortIdHtml} zostało przygotowane. Możesz je odebrać w restauracji.` 
        : `Dear ${safeName}, your order #${shortIdHtml} is ready. You can now collect it from the counter.`
    }</p>

    <div style="background-color: #FAF5EC; border: 1px dashed #BF4A08; padding: 15px; margin: 20px 0; text-align: center; border-radius: 6px;">
      <p style="margin: 0; font-weight: bold; color: #963D14; font-size: 15px;">
        ${isPl ? "Zapraszamy po odbiór!" : "Ready for collection!"}
      </p>
      <p style="margin: 5px 0 0 0; font-size: 12px; color: #785E52;">
        ${pickupAddr} | Tel: ${pickupPhone}
      </p>
    </div>

    <h3>${isPl ? "Szczegóły płatności" : "Payment details"}</h3>
    <p>
      <strong>${isPl ? "Metoda płatności:" : "Payment method:"}</strong> ${getPaymentMethodLabel(data.paymentMethod, data.lang || "pl")}<br />
      <strong>${isPl ? "Do zapłaty:" : "Amount due:"}</strong> ${Number(data.totalAmount).toFixed(2)} zł
    </p>
    ${getOrderTrackingSectionHtml(data)}
  `;

  return { subject, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Customer email: Delivery delivered/completed.
 */
export function getOrderDeliveredCustomerTemplate(data: OrderEmailData): { subject: string; html: string } {
  const isPl = data.lang === "pl";
  const shortId = sanitizeEmailHeaderText(data.referenceCode, 32);
  const shortIdHtml = escapeHtml(data.referenceCode);
  const safeName = escapeHtml(data.customerName);
  const subject = isPl 
    ? `Dziękujemy za zamówienie #${shortId}! — Delhi Delicious` 
    : `Thank you for order #${shortId}! — Delhi Delicious`;

  const body = `
    <h2>${isPl ? "Zamówienie Doręczone" : "Order Delivered"}</h2>
    <p>${
      isPl 
        ? `Witaj ${safeName}, Twoje zamówienie #${shortIdHtml} zostało oznaczone jako doręczone. Mamy nadzieję, że jedzenie Ci smakowało!` 
        : `Dear ${safeName}, your order #${shortIdHtml} has been successfully delivered. We hope you enjoyed your meal!`
    }</p>

    <p style="font-size: 15px; font-weight: bold; color: #963D14; text-align: center; margin: 35px 0 20px 0;">
      Smacznego! / Bon Appétit!
    </p>

    <div class="divider"></div>

    <p style="font-size: 11px; text-align: center; color: #785E52; line-height: 1.4; margin-bottom: 20px;">
      ${
        isPl 
          ? "Jeśli masz jakiekolwiek uwagi do swojego zamówienia, podziel się nimi dzwoniąc do nas bezpośrednio." 
          : "If you have any feedback regarding your order, please do not hesitate to contact us directly by phone."
      }
    </p>
    ${getOrderTrackingSectionHtml(data)}
  `;

  return { subject, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}

/**
 * Admin email: New order request needs action.
 */
export function getOrderNewAdminTemplate(data: OrderEmailData): { subject: string; html: string } {
  const shortId = sanitizeEmailHeaderText(data.referenceCode, 32);
  const shortIdHtml = escapeHtml(data.referenceCode);
  const typeLabel = sanitizeEmailHeaderText(data.orderType.toUpperCase(), 24);
  const safeName = escapeHtml(data.customerName);
  const safePhone = escapeHtml(data.customerPhone);
  const safeEmail = escapeHtml(data.customerEmail);
  const safeAddress = escapeHtml(data.deliveryAddressSummary);
  const safeNotes = escapeHtmlMultiline(data.customerNotes);
  const safeApproveUrl = data.approveUrl ? sanitizeHttpUrl(data.approveUrl) : null;
  const safeRejectUrl = data.rejectUrl ? sanitizeHttpUrl(data.rejectUrl) : null;
  const safeViewUrl = data.viewUrl ? sanitizeHttpUrl(data.viewUrl) : null;
  const subject = `[New Order] #${shortId} - ${typeLabel} @ ${Number(data.totalAmount).toFixed(2)} PLN`;

  const body = `
    <h2>New Order Pending Approval</h2>
    <p>A new order #${shortIdHtml} has been submitted by a customer and requires your validation.</p>
    
    <table class="details-table">
      <tr>
        <td class="label">Order Number</td>
        <td class="value">#${shortIdHtml}</td>
      </tr>
      <tr>
        <td class="label">Customer Name</td>
        <td class="value">${safeName}</td>
      </tr>
      <tr>
        <td class="label">Phone</td>
        <td class="value">${safePhone}</td>
      </tr>
      <tr>
        <td class="label">Email</td>
        <td class="value">${safeEmail}</td>
      </tr>
      <tr>
        <td class="label">Order Type</td>
        <td class="value" style="font-weight: bold; color: #963D14;">${escapeHtml(typeLabel)}</td>
      </tr>
      <tr>
        <td class="label">Payment Method</td>
        <td class="value">${getPaymentMethodLabel(data.paymentMethod, "en")}</td>
      </tr>
      ${
        data.orderType === "delivery" && data.deliveryAddressSummary
          ? `<tr><td class="label">Delivery Address</td><td class="value">${safeAddress}</td></tr>`
          : ""
      }
      ${
        safeNotes
          ? `<tr><td class="label">Customer Notes</td><td class="value">${safeNotes}</td></tr>`
          : ""
      }
    </table>

    <h3>Items Summary</h3>
    ${renderItemsTable(data.items, "en")}
    ${renderPricingSummary(data, "en")}

    <div style="text-align: center; margin-top: 30px;">
      ${
        safeApproveUrl && safeApproveUrl !== "#"
          ? `<a href="${safeApproveUrl}" class="btn" style="margin-right: 10px;">Approve Order</a>`
          : ""
      }
      ${
        safeRejectUrl && safeRejectUrl !== "#"
          ? `<a href="${safeRejectUrl}" class="btn btn-danger" style="margin-right: 10px;">Reject Order</a>`
          : ""
      }
      ${
        safeViewUrl && safeViewUrl !== "#"
          ? `<a href="${safeViewUrl}" class="btn btn-secondary">View in Admin Panel</a>`
          : ""
      }
    </div>
  `;

  return { subject, html: renderEmailLayout(subject, body, data.restaurantContact, data.logoUrl) };
}
