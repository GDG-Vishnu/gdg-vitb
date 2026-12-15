import { doc, getDoc } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { auth } from "@/lib/firebase-client";
import { getCurrentYearOfStudy } from "@/lib/roll-number";
import { invalidateEventDetail } from "@/lib/event-detail-cache";
import { invalidateEventListCache } from "@/lib/events-list-cache";
import type { UserSerialized } from "@/types/user";

export interface EventEligibilityCriteria {
  yearOfGrad?: boolean[];
  Dept?: string[];
}

/**
 * Checks whether a user profile satisfies an event's year-of-study and
 * department eligibility criteria. Returns `true` when criteria are empty or
 * no profile is loaded yet (optimistic UI).
 */
export function isUserEligibleForEvent(
  eligibilityCriteria: EventEligibilityCriteria | null | undefined,
  userProfile: Pick<
    UserSerialized,
    "admissionYear" | "isLateralEntry" | "branch"
  > | null,
): boolean {
  if (!eligibilityCriteria || !userProfile) return true;

  const admissionYear = userProfile.admissionYear ?? 0;
  const isLateralEntry = userProfile.isLateralEntry ?? false;
  const currentYear =
    admissionYear > 0
      ? getCurrentYearOfStudy(admissionYear, isLateralEntry)
      : null;

  const yearOfGrad = eligibilityCriteria.yearOfGrad ?? [];
  if (yearOfGrad.length > 0 && currentYear != null) {
    const idx = currentYear - 1;
    if (idx < 0 || idx >= yearOfGrad.length || !yearOfGrad[idx]) {
      return false;
    }
  }

  const eligibleDepts = eligibilityCriteria.Dept?.filter(Boolean) ?? [];
  if (eligibleDepts.length > 0 && userProfile.branch) {
    const normalized = eligibleDepts.map((d) => d.trim().toLowerCase());
    if (!normalized.includes(userProfile.branch.trim().toLowerCase())) {
      return false;
    }
  }

  return true;
}

export type RegistrationGuardResult =
  | { allowed: true }
  | {
      allowed: false;
      reason: "not-logged-in" | "profile-incomplete" | "blocked";
    };

/**
 * Sync eligibility check using the already-loaded userProfile from AuthContext.
 * Saves 1 Firestore read per registration attempt in the normal (logged-in) flow.
 */
export function checkRegistrationEligibility(
  userProfile: UserSerialized | null,
): RegistrationGuardResult {
  const user = auth.currentUser;

  if (!user || !userProfile) {
    return { allowed: false, reason: "not-logged-in" };
  }

  if (userProfile.isBlocked === true) {
    return { allowed: false, reason: "blocked" };
  }

  if (userProfile.profileCompleted !== true) {
    return { allowed: false, reason: "profile-incomplete" };
  }

  return { allowed: true };
}

/**
 * Async fallback — fetches the latest user profile from Firestore directly.
 * Use ONLY for the post-sign-in recheck where the component state may not
 * have re-rendered with the new userProfile yet.
 */
export async function fetchAndCheckEligibility(
  db: Firestore,
): Promise<RegistrationGuardResult> {
  const user = auth.currentUser;

  if (!user) return { allowed: false, reason: "not-logged-in" };

  const snap = await getDoc(doc(db, "client_users", user.uid));

  if (!snap.exists()) return { allowed: false, reason: "not-logged-in" };

  const data = snap.data();

  if (data.isBlocked === true) return { allowed: false, reason: "blocked" };

  if (data.profileCompleted !== true) {
    return { allowed: false, reason: "profile-incomplete" };
  }

  return { allowed: true };
}

export type RegisterForEventResult =
  | { ok: true; alreadyRegistered: boolean }
  | { ok: false; code: string; message: string };

/**
 * Registers the currently signed-in user for an event via the server-side
 * transactional API route (which enforces eligibility, registration window,
 * and atomic maxParticipants capacity), invalidates client caches, and
 * triggers a non-blocking confirmation email.
 */
export async function registerForEvent(
  eventId: string,
  eventTitle?: string | null,
  eventStartDate?: string | null,
): Promise<RegisterForEventResult> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      code: "NOT_LOGGED_IN",
      message: "Please sign in to register.",
    };
  }

  const idToken = await user.getIdToken();
  const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/register`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  const payload = (await res.json().catch(() => ({}))) as {
    alreadyRegistered?: boolean;
    whatsappLink?: string;
    googleSheetId?: string;
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    return {
      ok: false,
      code: payload.code ?? "REGISTRATION_FAILED",
      message: payload.error ?? "Failed to register for event.",
    };
  }

  invalidateEventDetail(eventId);
  invalidateEventListCache();

  // Send confirmation email (non-blocking) for newly created registrations
  if (!payload.alreadyRegistered && user.email) {
    const eventDate = eventStartDate
      ? new Date(eventStartDate).toLocaleDateString("en-US", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "TBA";

    fetch("/api/send-email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        mail: user.email,
        name: user.displayName ?? "",
        event_name: eventTitle ?? "Event",
        date: eventDate,
        whatsapp_link: payload.whatsappLink ?? "",
        sheet_id: payload.googleSheetId ?? "",
      }),
    }).catch((emailError) => {
      console.error("Failed to send confirmation email:", emailError);
    });
  }

  return {
    ok: true,
    alreadyRegistered: Boolean(payload.alreadyRegistered),
  };
}
