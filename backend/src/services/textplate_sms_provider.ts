import { prisma } from "../lib/prisma.js";
import { getOtpExpiryMinutes } from "./otp_service.js";

const TEXTPLATE_SEND_URL = "https://api.textplate.in/v1/send-sms";
const REQUEST_TIMEOUT_MS = 10_000;

export const getTextplateConfiguration = () => {
  if (process.env.OTP_PROVIDER !== "textplate") {
    throw new Error("OTP_PROVIDER must be configured as textplate.");
  }

  const apiToken = process.env.TEXTPLATE_API_TOKEN?.trim();
  if (!apiToken) {
    throw new Error("TEXTPLATE_API_TOKEN environment variable is missing.");
  }

  const templateId = process.env.TEXTPLATE_OTP_TEMPLATE_ID?.trim();
  if (!templateId) {
    throw new Error(
      "TEXTPLATE_OTP_TEMPLATE_ID environment variable is missing.",
    );
  }

  return { apiToken, templateId };
};

export const reserveTextplateTrialSend = async (): Promise<boolean> => {
  const configuredMaximum = process.env.TEXTPLATE_TRIAL_MAX_SENDS;
  if (!configuredMaximum) {
    throw new Error(
      "TEXTPLATE_TRIAL_MAX_SENDS environment variable is missing.",
    );
  }

  const maximum = Number(configuredMaximum);
  if (!Number.isSafeInteger(maximum) || maximum <= 0) {
    throw new Error("TEXTPLATE_TRIAL_MAX_SENDS must be a positive integer.");
  }

  const reservations = await prisma.$queryRaw<Array<{ id: number }>>`
    INSERT INTO "sms_trial_usage" ("id", "reserved_sends")
    VALUES (1, 1)
    ON CONFLICT ("id") DO UPDATE
    SET "reserved_sends" = "sms_trial_usage"."reserved_sends" + 1
    WHERE "sms_trial_usage"."reserved_sends" < ${maximum}
    RETURNING "id"
  `;

  return reservations.length === 1;
};

export const refundTextplateTrialSend = async (): Promise<void> => {
  await prisma.$executeRaw`
    UPDATE "sms_trial_usage"
    SET "reserved_sends" = GREATEST("reserved_sends" - 1, 0)
    WHERE "id" = 1
  `;
};

export const sendTextplateSms = async (
  phone: string,
  otp: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> => {
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw new Error("Phone number must be a valid 10-digit mobile number.");
  }

  const { apiToken, templateId } = getTextplateConfiguration();
  const expiryMinutes = getOtpExpiryMinutes();
  const form = new FormData();
  form.append("mobileNumber", `+91${phone}`);
  form.append("templateId", templateId);
  form.append("otpValue", otp);
  form.append(
    "expiryValue",
    `${expiryMinutes} ${expiryMinutes === 1 ? "minute" : "minutes"}`,
  );

  const response = await fetchFn(TEXTPLATE_SEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiToken}` },
    body: form,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  // The documented contract has no response body schema; HTTP 2xx is the acceptance signal.
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Textplate rejected the request with HTTP ${response.status}.`);
  }

  await response.body?.cancel();
};
