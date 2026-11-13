import type { User } from '@supabase/supabase-js'
import { supabase, supabaseUrl, supabasePublishableKey } from './supabase'

export interface OwnProfile {
  id: string
  displayName: string
}
export function validateDisplayName(value: string) {
  const name = value.trim()
  if (!name || [...name].length > 50)
    throw new Error('Enter a display name between 1 and 50 characters.')
  return name
}
const identityError = () =>
  new Error(
    'Your signed-in account changed or expired. Reopen Edit profile for your current account.',
  )
export async function fetchOwnProfile(expectedId: string): Promise<OwnProfile> {
  if (!supabase) throw new Error('Account access is not configured.')
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user || data.user.id !== expectedId) throw identityError()
  const result = await supabase
    .from('profiles')
    .select('id,display_name')
    .eq('id', expectedId)
    .maybeSingle()
  if (
    result.error ||
    result.status < 200 ||
    result.status >= 300 ||
    !result.data ||
    result.data.id !== expectedId ||
    typeof result.data.display_name !== 'string'
  )
    throw new Error('Could not load your saved profile. Please try again.')
  return {
    id: result.data.id,
    displayName: validateDisplayName(result.data.display_name),
  }
}

/** Use the existing Auth metadata update endpoint with a verified, captured JWT.
 * Unlike a mutable shared auth session, this request cannot switch its target
 * account if another tab signs in between verification and sending the update.
 * The existing database trigger synchronizes only that Auth user's profile UUID.
 */
export async function saveOwnDisplayName(
  expectedId: string,
  value: string,
): Promise<User> {
  const displayName = validateDisplayName(value)
  if (!supabase || !supabaseUrl || !supabasePublishableKey)
    throw new Error('Account access is not configured.')
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession()
  const session = sessionData.session
  if (
    sessionError ||
    !session ||
    session.user.id !== expectedId ||
    !session.access_token
  )
    throw identityError()
  const { data, error } = await supabase.auth.getUser(session.access_token)
  if (error || !data.user || data.user.id !== expectedId) throw identityError()
  let response: Response
  try {
    response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      method: 'PUT',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ data: { display_name: displayName } }),
    })
  } catch {
    throw new Error(
      'The response was lost. Your name may have been saved. Reload your profile to check before trying again.',
    )
  }
  if (!response.ok)
    throw new Error(
      response.status === 401 || response.status === 403
        ? 'Your sign-in expired. Sign in again before updating your profile.'
        : 'Could not save your display name. Please try again.',
    )
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error(
      'Could not confirm the profile update. Reload your profile to check.',
    )
  }
  const user =
    body && typeof body === 'object' && 'user' in body ? body.user : body
  if (
    !user ||
    typeof user !== 'object' ||
    !('id' in user) ||
    user.id !== expectedId ||
    !('user_metadata' in user) ||
    !user.user_metadata ||
    typeof user.user_metadata !== 'object' ||
    !('display_name' in user.user_metadata) ||
    user.user_metadata.display_name !== displayName
  )
    throw new Error(
      'The server did not confirm your profile update. Reload your profile to check.',
    )
  return user as User
}
