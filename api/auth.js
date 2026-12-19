import { createHmac, timingSafeEqual } from 'node:crypto'

const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000

export function parseAllowedUserIds(value) {
  const ids = new Set(
    value
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  )

  if (!ids.size) {
    throw new Error('SONOLUS_ALLOWED_USER_IDS must contain at least one Sonolus user ID.')
  }

  return ids
}

export function createSession(userProfile, secret, allowedUserIds, now = Date.now()) {
  if (!allowedUserIds.has(userProfile.id)) {
    return
  }

  const expiration = now + SESSION_LIFETIME_MS
  const payload = Buffer.from(
    JSON.stringify({
      userId: userProfile.id,
      handle: userProfile.handle,
      expiration,
    }),
  ).toString('base64url')
  const signature = sign(payload, secret)

  return {
    session: `${payload}.${signature}`,
    expiration,
  }
}

export function readSession(session, secret, allowedUserIds, now = Date.now()) {
  if (typeof session !== 'string') return

  const [payload, signature, extra] = session.split('.')
  if (!payload || !signature || extra !== undefined) return

  const expected = sign(payload, secret)
  const actualBytes = Buffer.from(signature)
  const expectedBytes = Buffer.from(expected)

  if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) {
    return
  }

  let claims
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return
  }

  if (
    typeof claims.userId !== 'string' ||
    typeof claims.handle !== 'string' ||
    typeof claims.expiration !== 'number' ||
    claims.expiration <= now ||
    !allowedUserIds.has(claims.userId)
  ) {
    return
  }

  return claims
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}
