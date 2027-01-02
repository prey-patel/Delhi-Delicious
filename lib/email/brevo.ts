import { restaurant } from "@/config/restaurant";
import "server-only";

export interface SendEmailPayload {
  toEmail: string;
  timeoutMs?: number;
  toName?: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
  replyTo?: {
    email: string;
    name?: string;
  };
}

export interface SendEmailResult {
  success: boolean;
  retryable?: boolean;
  messageId?: string;
  errorMessage?: string;
}

/**
 * Sends a transactional email using the Brevo SMTP API.
 */
export async function sendEmailViaBrevo(payload: SendEmailPayload): Promise<SendEmailResult> {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || restaurant.name;

  if (!apiKey) {
    return {
      success: false,
      errorMessage: "Brevo API key is not configured in environment variables."
    };
  }

  if (!senderEmail) {
    return {
      success: false,
      errorMessage: "Brevo sender email is not configured in environment variables."
    };
  }

  try {
    const signal = AbortSignal.timeout(payload.timeoutMs ?? 8000);
    const post = () => fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal,
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        "accept": "application/json"
      },
      body: JSON.stringify({
        sender: {
          name: senderName,
          email: senderEmail
        },
        to: [
          {
            email: payload.toEmail,
            name: payload.toName || payload.toEmail
          }
        ],
        ...(payload.replyTo ? {
          replyTo: {
            email: payload.replyTo.email,
            name: payload.replyTo.name || payload.replyTo.email
          }
        } : {}),
        subject: payload.subject,
        htmlContent: payload.htmlContent,
        ...(payload.textContent ? { textContent: payload.textContent } : {})
      })
    });


    let response = await post();
    // Retry a single explicit short refusal within the original timeout budget.
    if (response.status === 429) {
      const delay = response.headers.get("retry-after");
      if (delay === "0" || delay === "1") {
        await response.body?.cancel();
        await new Promise(resolve => setTimeout(resolve, Number(delay) * 1000));
        if (!signal.aborted) response = await post();
      }
    }
    if (!response.ok) {
      const errorMsg = "Mail provider returned HTTP " + response.status;
      return {
        success: false,
        retryable: response.status === 429 || response.status >= 500,
        errorMessage: errorMsg
      };
    }

    const responseData = await response.json();
    return {
      success: true,
      messageId: responseData.messageId
    };
  } catch (err: any) {
    return {
      success: false,
      errorMessage: "Mail acknowledgement unavailable. Check delivery before retrying."
    };
  }
}
