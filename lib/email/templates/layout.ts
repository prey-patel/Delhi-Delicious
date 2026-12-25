import { restaurant } from "@/config/restaurant";
import { escapeHtml, sanitizeHttpUrl } from "@/lib/security/html";
import { getCanonicalAppUrl } from "@/lib/seo/site-url";

export interface EmailRestaurantContact {
  name: string;
  address: string;
  phone: string;
  email: string;
}

/**
 * Shared HTML email shell styled to match Delhi Delicious warm cream,
 * espresso brown (#2E1913), and saffron burnt-orange (#BF4A08 / #963D14) theme.
 */
export function renderEmailLayout(
  title: string,
  bodyContentHtml: string,
  contact?: EmailRestaurantContact,
  customLogoUrl?: string
): string {
  const name = escapeHtml(contact?.name || restaurant.name);
  const address = escapeHtml(contact?.address || restaurant.address);
  const phone = escapeHtml(contact?.phone || restaurant.phone || "+48 739 683 485");
  const email = escapeHtml(contact?.email || restaurant.email);
  const siteUrl = getCanonicalAppUrl();
  const logoUrl = sanitizeHttpUrl(customLogoUrl || `${siteUrl}/images/logo.png`);
  const safeTitle = escapeHtml(title);

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    body {
      background-color: #FAF5EC;
      color: #2E1913;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 0;
      -webkit-font-smoothing: antialiased;
    }
    .container {
      max-width: 600px;
      margin: 32px auto;
      background: #FFFFFF;
      border: 1px solid #E8DFD1;
      border-radius: 10px;
      overflow: hidden;
      box-shadow: 0 4px 14px rgba(46, 25, 19, 0.06);
    }
    .header {
      background-color: #2E1913;
      padding: 25px 30px;
      text-align: left;
      border-bottom: 3px solid #BF4A08;
    }
    .content {
      padding: 36px 40px;
      line-height: 1.6;
      font-size: 14px;
      color: #2E1913;
    }
    .content h2 {
      font-family: "Georgia", serif;
      font-size: 19px;
      color: #2E1913;
      margin-top: 0;
      margin-bottom: 18px;
      border-bottom: 1px solid #E8DFD1;
      padding-bottom: 10px;
    }
    .content h3 {
      font-family: "Georgia", serif;
      font-size: 15px;
      color: #2E1913;
      margin-top: 24px;
      margin-bottom: 10px;
    }
    .details-table {
      width: 100%;
      margin: 20px 0;
      border-collapse: collapse;
      background: #FAF5EC;
      border: 1px solid #E8DFD1;
      border-radius: 6px;
    }
    .details-table td {
      padding: 12px 16px;
      border-bottom: 1px solid #E8DFD1;
    }
    .details-table tr:last-child td {
      border-bottom: none;
    }
    .label {
      font-weight: bold;
      color: #785E52;
      width: 40%;
      text-transform: uppercase;
      font-size: 11px;
      letter-spacing: 0.05em;
    }
    .value {
      color: #2E1913;
      font-weight: 600;
    }
    .items-list {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0 20px 0;
    }
    .items-list th {
      text-align: left;
      padding: 10px 12px;
      background: #963D14;
      color: #FFFFFF;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .items-list td {
      padding: 12px;
      border-bottom: 1px solid #E8DFD1;
      font-size: 13px;
      color: #2E1913;
    }
    .pricing-summary {
      width: 55%;
      margin-left: auto;
      margin-top: 16px;
      border-collapse: collapse;
    }
    .pricing-summary td {
      padding: 6px 12px;
      font-size: 13px;
      color: #2E1913;
    }
    .pricing-summary .total-row td {
      border-top: 2px solid #BF4A08;
      font-weight: bold;
      font-size: 15px;
      padding-top: 10px;
    }
    .btn {
      display: inline-block;
      background-color: #BF4A08;
      color: #FFFFFF !important;
      padding: 12px 24px;
      text-decoration: none;
      border-radius: 6px;
      font-weight: bold;
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      text-align: center;
      margin: 10px 4px;
    }
    .btn-secondary {
      background-color: #2E1913;
    }
    .btn-danger {
      background-color: #B83227;
    }
    .footer {
      background-color: #FAF5EC;
      padding: 26px 40px;
      text-align: center;
      border-top: 1px solid #E8DFD1;
      font-size: 11px;
      color: #785E52;
    }
    .footer p {
      margin: 4px 0;
    }
    .divider {
      height: 1px;
      background-color: #E8DFD1;
      margin: 25px 0;
    }
  </style>
</head>
<body>
  <div class="container" style="background-color: #FFFFFF; border: 1px solid #E8DFD1; color: #2E1913;">
    <div class="header" style="background-color: #2E1913; border-bottom: 3px solid #BF4A08; text-align: left; padding: 25px 30px;">
      <table border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
          <td width="70" valign="middle" style="padding-right: 15px;">
            <img src="${logoUrl}" alt="Delhi Delicious Logo" width="60" height="60" style="display: block; border-radius: 50%; border: 2px solid #E7C89E;" />
          </td>
          <td valign="middle" style="text-align: left;">
            <h1 style="color: #FFFDFA; font-family: 'Georgia', serif; font-size: 24px; font-weight: bold; letter-spacing: 0.14em; margin: 0; text-transform: uppercase; line-height: 1.1;">Delhi Delicious</h1>
            <p style="color: #E7C89E; font-size: 10px; letter-spacing: 0.2em; margin: 5px 0 0 0; text-transform: uppercase; line-height: 1;">Indian Restaurant</p>
          </td>
        </tr>
      </table>
    </div>
    <div class="content" style="color: #2E1913;">
      ${bodyContentHtml}
    </div>
    <div class="footer" style="background-color: #FAF5EC; border-top: 1px solid #E8DFD1; color: #785E52;">
      <p><strong>${name}</strong></p>
      <p>${address}</p>
      <p>Phone: ${phone} | Email: ${email}</p>
    </div>
  </div>
</body>
</html>
  `.trim();
}
