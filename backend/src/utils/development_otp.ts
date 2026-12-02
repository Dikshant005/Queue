export const DEVELOPMENT_OTP_TEST_PHONE = "0000000000";
export const DEVELOPMENT_OTP_TEST_CODE = "123456";

const isDevelopmentOtpTestModeEnabled = (): boolean =>
  process.env.NODE_ENV === "development" &&
  process.env.OTP_TEST_MODE === "true";

export const isDevelopmentOtpTestPhone = (phone: string): boolean =>
  isDevelopmentOtpTestModeEnabled() &&
  phone === DEVELOPMENT_OTP_TEST_PHONE;

export const getDevelopmentOtpTestCode = (
  phone: string,
): string | null =>
  isDevelopmentOtpTestPhone(phone) ? DEVELOPMENT_OTP_TEST_CODE : null;
