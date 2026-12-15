import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

const DEFAULT_APPS_SCRIPT_URL =
  process.env.APPS_SCRIPT_URL ||
  "https://script.google.com/macros/s/AKfycbzDhtmRyJ96WtZ3XAyJURoggi2vBRFi1p-h_eZRmFEbcWxx_fvkVT2-XB55AOm245Y3Ag/exec";

const CACHE_TTL_MS = 5 * 60 * 1000;
let _cachedUrl: string | null = null;
let _cacheExpiresAt = 0;

async function getAppsScriptUrl(): Promise<string> {
  if (_cachedUrl && Date.now() < _cacheExpiresAt) {
    return _cachedUrl;
  }
  try {
    const snap = await adminDb.collection("system_settings").doc("mail").get();
    const configured = snap.exists ? snap.data()?.appsScriptUrl : null;
    const resolved =
      typeof configured === "string" && /^https:\/\/.+/i.test(configured.trim())
        ? configured.trim()
        : DEFAULT_APPS_SCRIPT_URL;
    _cachedUrl = resolved;
    _cacheExpiresAt = Date.now() + CACHE_TTL_MS;
    return resolved;
  } catch (err) {
    console.warn("[send-email] Failed to read system_settings/mail, using fallback:", err);
    return _cachedUrl || DEFAULT_APPS_SCRIPT_URL;
  }
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const token = authHeader.slice(7).trim();
    const decoded = await adminAuth.verifyIdToken(token);

    const body = await request.json();

    // Validate required fields
    if (!body.mail || !body.name || !body.event_name || !body.date) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    // Prevent open-relay abuse: only allow sending to the authenticated user's email
    if (decoded.email && body.mail !== decoded.email) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const appsScriptUrl = await getAppsScriptUrl();

    // Forward request to Google Apps Script
    const response = await fetch(appsScriptUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        mail: decoded.email ?? body.mail,
        name: body.name,
        event_name: body.event_name,
        date: body.date,
        whatsapp_link: typeof body.whatsapp_link === "string" ? body.whatsapp_link : "",
        sheet_id: typeof body.sheet_id === "string" ? body.sheet_id : "",
      }),
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });

    const data = await response.json();

    if (data.status === "success") {
      return NextResponse.json({ success: true, message: "Email sent" });
    } else {
      console.error("Apps Script error:", data);
      return NextResponse.json(
        { error: data.message || "Failed to send email" },
        { status: 500 },
      );
    }
  } catch (error) {
    console.error("Email API error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
