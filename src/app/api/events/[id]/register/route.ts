import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { isUserEligibleForEvent } from "@/services/registration.service";

function parseTimestamp(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === "object" && val !== null && "toDate" in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return null;
}

class RegistrationError extends Error {
  status: number;
  code: string;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const token = authHeader.slice(7).trim();
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;

    const { id: eventId } = await params;
    if (!eventId || eventId.length > 128 || /[\/]/.test(eventId)) {
      return NextResponse.json({ error: "Invalid event ID" }, { status: 400 });
    }

    const regId = `${uid}_${eventId}`;
    const userRef = adminDb.collection("client_users").doc(uid);
    const eventRef = adminDb.collection("managed_events").doc(eventId);
    const eventRegRef = eventRef.collection("registrations").doc(regId);
    const userRegRef = userRef.collection("registrations").doc(eventId);
    const regColRef = eventRef.collection("registrations");

    const result = await adminDb.runTransaction(async (tx) => {
      const [userSnap, eventSnap, userRegSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(eventRef),
        tx.get(userRegRef),
      ]);

      if (!userSnap.exists) {
        throw new RegistrationError(
          "PROFILE_NOT_FOUND",
          "User profile not found.",
          404,
        );
      }

      const userData = userSnap.data()!;
      if (userData.isBlocked === true) {
        throw new RegistrationError(
          "BLOCKED",
          "Your account has been blocked. Contact the admin.",
          403,
        );
      }
      if (userData.profileCompleted !== true) {
        throw new RegistrationError(
          "PROFILE_INCOMPLETE",
          "Complete your profile first to register for events.",
          400,
        );
      }

      if (!eventSnap.exists) {
        throw new RegistrationError("EVENT_NOT_FOUND", "Event not found.", 404);
      }

      const ev = eventSnap.data()!;
      if (ev.status === "COMPLETED") {
        throw new RegistrationError(
          "EVENT_COMPLETED",
          "This event has concluded. Registrations are closed.",
          400,
        );
      }
      if (ev.isRegistrationOpen !== true) {
        throw new RegistrationError(
          "REGISTRATION_CLOSED",
          "Registrations are closed for this event.",
          400,
        );
      }

      if (
        !isUserEligibleForEvent(ev.eligibilityCriteria, {
          admissionYear: userData.admissionYear ?? 0,
          isLateralEntry: userData.isLateralEntry ?? false,
          branch: userData.branch ?? "",
        })
      ) {
        throw new RegistrationError(
          "NOT_ELIGIBLE",
          "You are not eligible for this event.",
          403,
        );
      }

      if (userRegSnap.exists) {
        return {
          alreadyRegistered: true,
          whatsappLink: ev.whatsappLink ?? "",
          googleSheetId: ev.googleSheetId ?? "",
        };
      }

      const maxParticipants = Number(ev.maxParticipants ?? 0);
      if (maxParticipants > 0) {
        const countSnap = await tx.get(regColRef.count());
        const currentCount = countSnap.data().count;
        if (currentCount >= maxParticipants) {
          throw new RegistrationError(
            "CAPACITY_FULL",
            `Maximum participants (${maxParticipants}) reached. Registrations are full.`,
            409,
          );
        }
      }

      const displayName = userData.name ?? decoded.name ?? "";
      const email = userData.email ?? decoded.email ?? "";
      const phone = userData.phoneNumber ?? "";

      tx.set(eventRegRef, {
        userId: uid,
        name: displayName,
        email,
        phone,
        registrationType: "Individual",
        registeredAt: FieldValue.serverTimestamp(),
        isCheckedIn: false,
        checkedInAt: null,
      });

      tx.set(userRegRef, {
        event_id: eventId,
        event_name: ev.title ?? "Unknown Event",
        event_date: new Date().toISOString(),
        isAttended: false,
        certificationLink: "",
        snapshot_title: ev.title ?? "",
        snapshot_bannerImage: ev.bannerImage ?? "",
        snapshot_posterImage: ev.posterImage ?? "",
        snapshot_startDate: parseTimestamp(ev.startDate),
        snapshot_endDate: parseTimestamp(ev.endDate),
        snapshot_status: ev.status ?? "UPCOMING",
        snapshot_venue: ev.venue ?? "",
        snapshot_mode: ev.mode ?? "OFFLINE",
        snapshot_eventType: ev.eventType ?? "WORKSHOP",
      });

      return {
        alreadyRegistered: false,
        whatsappLink: ev.whatsappLink ?? "",
        googleSheetId: ev.googleSheetId ?? "",
      };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof RegistrationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    console.error("[Register API] failed:", err);
    return NextResponse.json(
      { error: "Failed to register for event" },
      { status: 500 },
    );
  }
}
