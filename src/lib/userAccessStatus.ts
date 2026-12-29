/**
 * Where a user is in the sign-in lifecycle — shown as a badge on the Users page.
 * Pure and client-safe; derived from fields returned by the admin user list.
 */
export type UserAccessStatus = "active" | "reset_sent" | "invited" | "invite_expired" | "not_invited";

export interface UserAccessFields {
  lastLoginAt: string | Date | null;
  /** When the user last set a password from an emailed link. */
  passwordSetAt: string | Date | null;
  /** Expiry of the user's unused, unexpired link, if any. */
  pendingLinkExpiresAt: string | Date | null;
  /** When the most recent link was sent (used or not). */
  lastLinkSentAt: string | Date | null;
}

export function userAccessStatus(u: UserAccessFields): UserAccessStatus {
  const hasAccess = Boolean(u.lastLoginAt || u.passwordSetAt);
  if (hasAccess) return u.pendingLinkExpiresAt ? "reset_sent" : "active";
  if (u.pendingLinkExpiresAt) return "invited";
  return u.lastLinkSentAt ? "invite_expired" : "not_invited";
}

/** Users who should get an invite when an admin clicks "Send invites". */
export const needsInvite = (u: UserAccessFields) => {
  const status = userAccessStatus(u);
  return status === "not_invited" || status === "invite_expired";
};

export const USER_ACCESS_STATUS_LABEL: Readonly<Record<UserAccessStatus, string>> = {
  active: "Active",
  reset_sent: "Reset link sent",
  invited: "Invited",
  invite_expired: "Invite expired",
  not_invited: "Not invited",
};
