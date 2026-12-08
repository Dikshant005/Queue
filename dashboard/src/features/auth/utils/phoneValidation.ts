const INDIA_MOBILE_REGEX = /^[6-9]\d{9}$/
const SIX_DIGIT_OTP_REGEX = /^\d{6}$/

export function normalizeIndianPhoneInput(raw: string): string {
  const digitsOnly = raw.replace(/\D/g, '')
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2)
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return digitsOnly.slice(1)
  }
  return digitsOnly
}

export function validateIndianPhone(phone: string): string | null {
  if (!phone) {
    return 'Phone number is required.'
  }
  if (!INDIA_MOBILE_REGEX.test(phone)) {
    return 'Enter a valid 10-digit Indian mobile number starting with 6–9.'
  }
  return null
}

export function validateOtpCode(otp: string): string | null {
  if (!otp) {
    return 'Enter the 6-digit verification code.'
  }
  if (!SIX_DIGIT_OTP_REGEX.test(otp)) {
    return 'Verification code must be exactly 6 digits.'
  }
  return null
}

export function maskPhoneNumber(phone: string): string {
  if (phone.length !== 10) {
    return phone
  }
  return `+91 ${phone.slice(0, 2)}••••${phone.slice(6)}`
}
