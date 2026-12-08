const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const BRANCH_PHONE_REGEX = /^[+0-9()\s-]+$/

export function validateBusinessName(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length < 2) {
    return 'Business name must be at least 2 characters.'
  }
  if (trimmed.length > 120) {
    return 'Business name must be at most 120 characters.'
  }
  return null
}

export function validateOptionalText(
  value: string,
  maxLength: number,
  label: string,
): string | null {
  const trimmed = value.trim()
  if (trimmed.length > maxLength) {
    return `${label} must be at most ${maxLength} characters.`
  }
  return null
}

export function validateUuidList(ids: string[]): string | null {
  if (ids.length > 10) {
    return 'Select at most 10 categories.'
  }
  const seen = new Set<string>()
  for (const id of ids) {
    if (!UUID_REGEX.test(id)) {
      return `Invalid category UUID: ${id}`
    }
    const lower = id.toLowerCase()
    if (seen.has(lower)) {
      return 'Duplicate categories are not allowed.'
    }
    seen.add(lower)
  }
  return null
}

export function validateBranchForm(values: {
  name: string
  address: string
  city: string
  latitude: string
  longitude: string
  phone: string
}): Record<string, string> {
  const errors: Record<string, string> = {}

  const name = values.name.trim()
  if (name.length < 2 || name.length > 120) {
    errors.name = 'Branch name must be 2 to 120 characters.'
  }

  const address = values.address.trim()
  if (address.length < 3 || address.length > 300) {
    errors.address = 'Branch address must be 3 to 300 characters.'
  }

  if (values.city.trim().length > 120) {
    errors.city = 'City must be at most 120 characters.'
  }

  const lat = Number(values.latitude)
  if (!values.latitude.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.latitude = 'Latitude must be between -90 and 90.'
  }

  const lng = Number(values.longitude)
  if (
    !values.longitude.trim() ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    errors.longitude = 'Longitude must be between -180 and 180.'
  }

  const phone = values.phone.trim()
  if (phone) {
    if (phone.length < 6 || phone.length > 25 || !BRANCH_PHONE_REGEX.test(phone)) {
      errors.phone = 'Phone must be 6–25 characters using digits, +, spaces, (), or -.'
    }
  }

  return errors
}

export function validateCatalogServiceForm(values: {
  name: string
  description: string
}): Record<string, string> {
  const errors: Record<string, string> = {}
  const name = values.name.trim()
  if (name.length < 2 || name.length > 120) {
    errors.name = 'Service name must be 2 to 120 characters.'
  }
  if (values.description.trim().length > 1000) {
    errors.description = 'Description must be at most 1000 characters.'
  }
  return errors
}

export function validateBranchServiceForm(values: {
  price: string
  durationMinutes: string
}): Record<string, string> {
  const errors: Record<string, string> = {}

  const price = Number(values.price)
  if (
    !values.price.trim() ||
    !Number.isFinite(price) ||
    price < 0 ||
    price > 10_000_000 ||
    Math.abs(price * 100 - Math.round(price * 100)) >= 1e-6
  ) {
    errors.price =
      'Price must be between 0 and 10,000,000 with at most 2 decimal places.'
  }

  const duration = Number(values.durationMinutes)
  if (
    !values.durationMinutes.trim() ||
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 1440
  ) {
    errors.durationMinutes = 'Duration must be a whole number between 1 and 1440 minutes.'
  }

  return errors
}
