"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";

const bucket = "equra-content";
const maxBytes = 25 * 1024 * 1024;
const contentTypes = { video: "video/mp4", cheatsheet: "application/pdf" } as const;
type Kind = keyof typeof contentTypes;
type Sort = "latest" | "price" | "rating";
type Item = {
  id: string; title: string; description: string; kind: Kind; price: number;
  rating: number | null; rating_count: number; own_rating: number | null;
  own: boolean | null; bought: boolean; object_name: string | null;
};
type Media = { id: string; url: string };

const copy = {
  en: {
    heading: "Learning marketplace", catalog: "Catalog", library: "My library", filter: "Type",
    all: "All content", video: "Video course", cheatsheet: "Cheatsheet", order: "Sort",
    latest: "Newest", price: "Lowest price", rating: "Highest rated", buy: "Buy with test EQ",
    access: "Open content", owned: "Purchased", mine: "Your listing", pause: "Close player",
    submit: "Publish content", title: "Title", about: "Description", cost: "Price in EQ", file: "File (up to 25 MB)",
    signIn: "Sign in to purchase", permission: "Purchase permission is required.", noItems: "No content found.",
    saved: "Content published.", orderComplete: "Added to your library.", score: "Your rating",
    send: "Save rating", failed: "The action could not be completed. Check the file, permission or balance.",
    fileError: "Select an MP4 or PDF of the selected type, up to 25 MB.", loading: "Loading content…"
  },
  tr: {
    heading: "İçerik pazarı", catalog: "Katalog", library: "Kütüphanem", filter: "Tür",
    all: "Tüm içerikler", video: "Video eğitim", cheatsheet: "Cheatsheet", order: "Sırala",
    latest: "En yeni", price: "En düşük fiyat", rating: "En yüksek puan", buy: "Test EQ ile satın al",
    access: "İçeriği aç", owned: "Satın alındı", mine: "Kendi ilanın", pause: "Oynatıcıyı kapat",
    submit: "İçerik yayımla", title: "Başlık", about: "Açıklama", cost: "EQ fiyatı", file: "Dosya (en fazla 25 MB)",
    signIn: "Satın almak için giriş yap", permission: "Hesabına satın alma izni gerekiyor.", noItems: "İçerik bulunamadı.",
    saved: "İçerik yayımlandı.", orderComplete: "Kütüphanene eklendi.", score: "Puanın",
    send: "Puanı kaydet", failed: "İşlem yapılamadı. Dosyayı, izinleri veya bakiyeni kontrol et.",
    fileError: "Seçili türe uygun, en fazla 25 MB bir MP4 veya PDF seç.", loading: "İçerikler yükleniyor…"
  }
};

export function ContentMarket({ client, language, session, onWalletChange }: {
  client: SupabaseClient; language: keyof typeof copy; session: Session | null; onWalletChange: () => void;
}) {
  const t = copy[language];
  const [items, setItems] = useState<Item[] | null>(null);
  const [kind, setKind] = useState<Kind | "all">("all");
  const [uploadKind, setUploadKind] = useState<Kind>("video");
  const [sort, setSort] = useState<Sort>("latest");
  const [library, setLibrary] = useState(false);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<"saved" | "orderComplete" | "failed" | "fileError" | null>(null);
  const [current, setCurrent] = useState<Media | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const draft = useRef<{ file: File; object: string } | null>(null);
  const format = new Intl.NumberFormat(language);
  const read = useCallback((signal: AbortSignal) => client.rpc("content_market", {
    sort_by: sort, library
  }).abortSignal(signal), [client, sort, library]);

  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      setItems(error ? [] : data as Item[]);
      if (error) setNotice("failed");
    });
    return () => controller.abort();
  }, [read, revision]);

  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice(null);
    try { await fn(); } catch { setNotice("failed"); }
    finally { lock.current = false; setBusy(false); }
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const target = event.currentTarget;
    const data = new FormData(target);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > maxBytes || file.type !== contentTypes[uploadKind]) {
      setNotice("fileError");
      return;
    }
    void run(async () => {
      if (!draft.current || draft.current.file !== file) {
        const object = session.user.id + "/" + crypto.randomUUID() + (uploadKind === "video" ? ".mp4" : ".pdf");
        const upload = await client.storage.from(bucket).upload(object, file, { upsert: false, contentType: file.type });
        if (upload.error) throw upload.error;
        draft.current = { file, object };
      }
      const listing = await client.rpc("publish_content", {
        kind: uploadKind,
        title: String(data.get("title")),
        description: String(data.get("description")),
        object_path: draft.current.object,
        price_units: Math.round(Number(data.get("price")) * 100)
      });
      if (listing.error) throw listing.error;
      draft.current = null;
      target.reset();
      setNotice("saved");
      setRevision(i => i + 1);
    });
  }

  const visible = items?.filter(item => kind === "all" || item.kind === kind);
  const canBuy = session?.user.app_metadata.equra_market_spending === true;
  const canSell = session?.user.app_metadata.equra_market_selling === true;

  return <section className="card lessons" id="market" aria-labelledby="market-title">
    <h2 id="market-title">{t.heading}</h2>
    <div className="lesson-actions market-controls">
      <button aria-pressed={!library} onClick={() => { setLibrary(false); setCurrent(null); }}>{t.catalog}</button>
      {session && <button aria-pressed={library} onClick={() => { setLibrary(true); setCurrent(null); }}>{t.library}</button>}
      <label>{t.filter}<select value={kind} onChange={e => { setKind(e.target.value as Kind | "all"); setCurrent(null); }}>
        <option value="all">{t.all}</option><option value="video">{t.video}</option><option value="cheatsheet">{t.cheatsheet}</option>
      </select></label>
      <label>{t.order}<select value={sort} onChange={e => setSort(e.target.value as Sort)}>
        <option value="latest">{t.latest}</option><option value="price">{t.price}</option><option value="rating">{t.rating}</option>
      </select></label>
    </div>
    {notice && <p role={notice === "failed" || notice === "fileError" ? "alert" : "status"}>{t[notice]}</p>}
    {canSell && <details><summary>{t.submit}</summary>
      <form onSubmit={publish}>
        <label>{t.filter}<select value={uploadKind} onChange={e => setUploadKind(e.target.value as Kind)}>
          <option value="video">{t.video}</option><option value="cheatsheet">{t.cheatsheet}</option>
        </select></label>
        <label>{t.title}<input name="title" required minLength={3} maxLength={100} /></label>
        <label>{t.about}<textarea name="description" required minLength={10} maxLength={2000} /></label>
        <label>{t.cost}<input name="price" type="number" required min={1} max={100000} step=".01" /></label>
        <label>{t.file}<input key={uploadKind} name="file" type="file" accept={contentTypes[uploadKind]} required /></label>
        <button disabled={busy}>{t.submit}</button>
      </form>
    </details>}
    {!items && <p role="status">{t.loading}</p>}
    {items && !visible?.length && <p className="subtle">{t.noItems}</p>}
    <div className="lesson-list">{visible?.map(item => <article key={item.id}>
      <span className="subtle">{t[item.kind]}</span>
      <h3>{item.title}</h3>
      <p>{item.description}</p>
      <p><strong>{format.format(item.price / 100)} EQ</strong>{item.rating !== null && <> · {format.format(item.rating)} ★ ({item.rating_count})</>}</p>
      {item.own && <p>{t.mine}</p>}
      {item.bought && <p>{t.owned}</p>}
      {session && canBuy && !item.own && !item.bought && <button disabled={busy} onClick={() => void run(async () => {
        const result = await client.rpc("buy_content", { listing: item.id });
        if (result.error) throw result.error;
        setNotice("orderComplete");
        setRevision(i => i + 1);
        onWalletChange();
      })}>{t.buy}</button>}
      {!session && <a href="#account">{t.signIn}</a>}
      {session && !canBuy && !item.own && !item.bought && <p className="subtle">{t.permission}</p>}
      {item.object_name && <button disabled={busy} onClick={() => void run(async () => {
        const { data, error } = await client.storage.from(bucket).createSignedUrl(item.object_name!, 900);
        if (error) throw error;
        setCurrent({ id: item.id, url: data.signedUrl });
      })}>{t.access}</button>}
      {current?.id === item.id && <div className="content-preview">
        {item.kind === "video" ? <video controls playsInline src={current.url} aria-label={item.title} />
          : <a href={current.url} target="_blank" rel="noopener noreferrer">{item.title} (PDF)</a>}
        <button onClick={() => setCurrent(null)}>{t.pause}</button>
      </div>}
      {item.bought && item.own_rating === null && <form onSubmit={event => {
        event.preventDefault();
        const stars = Number(new FormData(event.currentTarget).get("stars"));
        void run(async () => {
          const result = await client.rpc("rate_content", { listing: item.id, stars });
          if (result.error) throw result.error;
          setRevision(i => i + 1);
        });
      }}>
        <label>{t.score}<select name="stars" defaultValue="5">{[5,4,3,2,1].map(n => <option key={n}>{n}</option>)}</select></label>
        <button disabled={busy}>{t.send}</button>
      </form>}
      {item.own_rating !== null && <p>{t.score} {item.own_rating}/5</p>}
    </article>)}</div>
  </section>;
}
