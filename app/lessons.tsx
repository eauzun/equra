"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LessonMedia } from "./lesson-media";

const labels = {
  en: {
    title: "Live lessons", publish: "Publish a test lesson", offerTitle: "Lesson title",
    eq: "Price in EQ", minutes: "Minutes", request: "Request lesson", scope: "Lesson brief",
    start: "Start time", refresh: "Refresh lessons", yours: "Your bookings", empty: "No lesson offers yet.",
    noBookings: "You have no lesson requests yet.", publishButton: "Publish", message: "Brief message", send: "Send",
    confirm: "Confirm terms", pending: "Confirmed. Waiting for the other participant.", update: "Update terms",
    cancel: "Cancel", release: "Confirm completion and release EQ", failed: "The action failed. Refresh and check the schedule, terms or test balance.",
    brief: "Discussing brief", reserved: "EQ held in escrow", settled: "Completed", cancelled: "Cancelled", rate: "Rate this lesson", own: "Your rating", other: "Received rating"
  },
  tr: {
    title: "Canlı dersler", publish: "Test dersi yayımla", offerTitle: "Ders başlığı",
    eq: "EQ fiyatı", minutes: "Dakika", request: "Ders talep et", scope: "Ders brief’i",
    start: "Başlangıç saati", refresh: "Dersleri yenile", yours: "Rezervasyonların", empty: "Henüz ders ilanı yok.",
    noBookings: "Henüz ders talebin yok.", publishButton: "Yayımla", message: "Brief mesajı", send: "Gönder",
    confirm: "Koşulları onayla", pending: "Onaylandı. Diğer katılımcı bekleniyor.", update: "Koşulları güncelle",
    cancel: "İptal et", release: "Tamamlandığını onayla ve EQ’yu serbest bırak", failed: "İşlem yapılamadı. Yenileyip saati, koşulları veya test bakiyesini kontrol et.",
    brief: "Brief görüşmesi", reserved: "EQ emanette", settled: "Tamamlandı", cancelled: "İptal edildi", rate: "Dersi değerlendir", own: "Verdiğin puan", other: "Aldığın puan"
  }
};

type Offer = { id: string; title: string; price: number; duration_minutes: number; tutor_id: string };
type Booking = Offer & {
  scope: string; starts_at: string; student_id: string;
  student_confirmed: boolean; tutor_confirmed: boolean;
  phase: "brief" | "reserved" | "settled" | "cancelled";
  messages: { id: number; body: string; author_id: string }[];
};

function localDate(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function Lessons({ client, userId, language, accessToken, onWalletChange }: {
  client: SupabaseClient;
  userId: string;
  language: keyof typeof labels;
  accessToken: string;
  onWalletChange: () => void;
}) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [ratings, setRatings] = useState<Record<string, { own: number | null; other: number | null; closed: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const t = labels[language];
  const format = new Intl.NumberFormat(language);
  const read = useCallback(async () => {
    const [market, mine, review] = await Promise.all([
      client.rpc("test_lesson_offers"), client.rpc("my_test_lessons"), client.rpc("my_test_lesson_ratings")
    ]);
    if (market.error || mine.error || review.error) return false;
    setRatings(review.data);
    setOffers(market.data as Offer[]);
    setBookings(mine.data as Booking[]);
    return true;
  }, [client]);

  useEffect(() => {
    void read().then(ok => { if (!ok) setError(true); }).catch(() => setError(true));
  }, [read]);

  async function action(name?: string, values?: Record<string, unknown>) {
    if (busy) return false;
    setBusy(true);
    setError(false);
    try {
      if (name) {
        const response = await client.rpc(name, values);
        if (response.error) { setError(true); return false; }
        onWalletChange();
      }
      setError(!(await read()));
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function form(event: FormEvent<HTMLFormElement>, run: (data: FormData) => Promise<boolean>) {
    event.preventDefault();
    const target = event.currentTarget;
    void run(new FormData(target)).then(ok => { if (ok) target.reset(); });
  }

  const quote = (offer: Offer) => format.format(offer.price / 100) + " EQ · " + offer.duration_minutes + " " + t.minutes.toLowerCase();
  const terms = (data: FormData) => ({
    brief: String(data.get("scope")),
    lesson_start: new Date(String(data.get("start"))).toISOString()
  });

  return <section className="card lessons">
    <div className="section-head"><h2>{t.title}</h2><button disabled={busy} onClick={() => void action()}>{t.refresh}</button></div>
    {error && <p role="alert">{t.failed}</p>}
    <details>
      <summary>{t.publish}</summary>
      <form onSubmit={event => form(event, data => action("create_test_lesson_offer", {
        title: String(data.get("title")), price_units: Math.round(Number(data.get("price")) * 100), minutes: Number(data.get("minutes"))
      }))}>
        <label>{t.offerTitle}<input name="title" required minLength={3} maxLength={100} /></label>
        <label>{t.eq}<input name="price" type="number" required min="1" max="100000" step=".01" /></label>
        <label>{t.minutes}<input name="minutes" type="number" required min="15" max="180" defaultValue="45" /></label>
        <button disabled={busy}>{t.publishButton}</button>
      </form>
    </details>
    {!offers.length && <p className="subtle">{t.empty}</p>}
    <div className="lesson-list">{offers.map(offer => <article key={offer.id}>
      <h3>{offer.title}</h3><p>{quote(offer)}</p>
      {offer.tutor_id !== userId && <details><summary>{t.request}</summary>
        <form onSubmit={event => form(event, data => action("request_test_lesson", { offer: offer.id, ...terms(data) }))}>
          <label>{t.scope}<textarea name="scope" required minLength={3} maxLength={1000} /></label>
          <label>{t.start}<input type="datetime-local" name="start" required /></label>
          <button disabled={busy}>{t.request}</button>
        </form>
      </details>}
    </article>)}</div>
    <h2>{t.yours}</h2>
    {!bookings.length && <p className="subtle">{t.noBookings}</p>}
    <div className="lesson-list">{bookings.map(booking => {
      const student = booking.student_id === userId;
      const confirmed = student ? booking.student_confirmed : booking.tutor_confirmed;
      const rating = ratings[booking.id];
      return <article key={booking.id}>
        <h3>{booking.title}</h3>
        <p><strong>{t[booking.phase]}</strong> · {quote(booking)}</p>
        <p>{new Date(booking.starts_at).toLocaleString(language)}</p>
        <p className="brief-text">{booking.scope}</p>
        {booking.messages.length > 0 && <ul className="brief-messages">{booking.messages.map(message =>
          <li key={message.id}><strong>{message.author_id === userId ? (language === "tr" ? "Sen" : "You") : (language === "tr" ? "Diğer katılımcı" : "Other participant")}</strong> {message.body}</li>
        )}</ul>}
        {booking.phase === "brief" && <>
          <form onSubmit={event => form(event, data => action("post_test_lesson_message", { booking: booking.id, message: String(data.get("message")) }))}>
            <label>{t.message}<input name="message" required maxLength={1000} /></label><button disabled={busy}>{t.send}</button>
          </form>
          <details><summary>{t.update}</summary>
            <form key={booking.scope + booking.starts_at} onSubmit={event => form(event, data => action("update_test_lesson_brief", { booking: booking.id, ...terms(data) }))}>
              <label>{t.scope}<textarea name="scope" required minLength={3} maxLength={1000} defaultValue={booking.scope} /></label>
              <label>{t.start}<input type="datetime-local" name="start" required defaultValue={localDate(booking.starts_at)} /></label>
              <button disabled={busy}>{t.update}</button>
            </form>
          </details>
          {confirmed ? <p>{t.pending}</p> : <button disabled={busy} onClick={() => void action("confirm_test_lesson", {
            booking: booking.id, expected_scope: booking.scope, expected_start: booking.starts_at
          })}>{t.confirm}</button>}
        </>}
        {rating && <div>
          {rating.own && <p>{t.own} · {rating.own}/5</p>}
          {rating.other && <p>{t.other} · {rating.other}/5</p>}
          {!rating.own && !rating.closed && <form onSubmit={event => form(event, data => action("rate_test_lesson", {
            booking: booking.id, stars: Number(data.get("stars"))
          }))}>
            <label>{t.rate}<select name="stars" defaultValue="5">{[5, 4, 3, 2, 1].map(n => <option key={n}>{n}</option>)}</select></label>
            <button disabled={busy}>{t.send}</button>
          </form>}
        </div>}
        {booking.phase === "reserved" && <LessonMedia booking={booking.id} accessToken={accessToken} language={language} />}
        <div className="lesson-actions">
          {booking.phase === "reserved" && student && <button disabled={busy} onClick={() => void action("complete_test_lesson", { booking: booking.id })}>{t.release}</button>}
          {(booking.phase === "brief" || (booking.phase === "reserved" && !student)) && <button disabled={busy} onClick={() => void action("cancel_test_lesson", { booking: booking.id })}>{t.cancel}</button>}
        </div>
      </article>;
    })}</div>
  </section>;
}
