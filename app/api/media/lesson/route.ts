import { createClient } from "@supabase/supabase-js";
import { AccessToken, TrackSource } from "livekit-server-sdk";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const earlyJoinMs = 5 * 60_000;

type Reservation = {
  id: string;
  student_id: string;
  tutor_id: string;
  phase: string;
  starts_at: string;
  duration_minutes: number;
};

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ") || bearer.length > 8000) return reply({ error: "unauthorized" }, 401);

  // A UUID request body is bounded even when Content-Length is absent.
  const reader = request.body?.getReader();
  if (!reader) return reply({ error: "invalid_booking" }, 400);
  let body = "";
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > 256 || body.length + value.byteLength > 256) {
        await reader.cancel();
        return reply({ error: "invalid_booking" }, 400);
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } catch {
    return reply({ error: "invalid_booking" }, 400);
  } finally {
    reader.releaseLock();
  }

  let id: unknown;
  try { id = JSON.parse(body)?.booking; }
  catch { return reply({ error: "invalid_booking" }, 400); }
  if (typeof id !== "string" || !uuid.test(id)) return reply({ error: "invalid_booking" }, 400);

  const { NEXT_PUBLIC_SUPABASE_URL: database, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
    LIVEKIT_URL: url, LIVEKIT_API_KEY: issuer, LIVEKIT_API_SECRET: secret } = process.env;
  if (!database || !key || !url || !issuer || !secret) return reply({ error: "unavailable" }, 503);

  const client = createClient(database, key, {
    global: { headers: { Authorization: bearer } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
  });
  const { data: identity, error: authError } = await client.auth.getUser(bearer.slice(7));
  const user = identity.user;
  if (authError || !user) return reply({ error: "unauthorized" }, 401);

  // This server-managed permission will be set by the age and consent workflow.
  if (user.app_metadata.equra_lesson_media !== true) return reply({ error: "media_permission" }, 403);

  const { data, error } = await client.rpc("my_test_lessons");
  if (error || !Array.isArray(data)) return reply({ error: "unavailable" }, 503);
  const booking = (data as Reservation[]).find(b => b.id === id);
  if (!booking || booking.phase !== "reserved" || ![booking.student_id, booking.tutor_id].includes(user.id)) {
    return reply({ error: "booking_unavailable" }, 403);
  }

  const now = Date.now();
  const start = Date.parse(booking.starts_at);
  const end = start + booking.duration_minutes * 60_000;
  if (!Number.isFinite(end) || now < start - earlyJoinMs || now >= end)
    return reply({ error: "outside_window" }, 403);

  const ttl = Math.max(1, Math.min(60, Math.ceil((end - now) / 1000)));
  const token = new AccessToken(issuer, secret, { identity: user.id, ttl });
  token.addGrant({
    room: "lesson-" + booking.id,
    roomJoin: true,
    canPublish: true,
    canPublishData: false,
    canSubscribe: true,
    canUpdateOwnMetadata: false,
    canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE]
  });
  return reply({ url, token: await token.toJwt(), remainingMs: end - now });
}
