"use client";

import { createClient, type Session } from "@supabase/supabase-js";
import { useEffect, useState, type FormEvent } from "react";
import { strings } from "./strings";
import { Lessons } from "./lessons";
import { ContentMarket } from "./content-market";
import { StudyRooms } from "./study/study-rooms";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabase = url && key ? createClient(url, key) : null;
const buckets = ["purchased", "earned", "promo"] as const;
type Bucket = (typeof buckets)[number];
type Totals = Record<Bucket | "withdrawable", string>;
type Event = { sequence: string; amount: string; bucket: Bucket; occurred_at: string };
type Wallet = { totals: Totals; events: Event[] };

function formatEq(amount: string, format: Intl.NumberFormat) {
  const units = BigInt(amount);
  const absolute = units < 0n ? -units : units;
  const integer = format.format(absolute / 100n);
  const fraction = absolute % 100n;
  const separator = format.formatToParts(0.1).find(p => p.type === "decimal")?.value ?? ".";
  return (units < 0n ? "−" : "") + integer + (fraction ? separator + String(fraction).padStart(2, "0") : "");
}

export function Workspace() {
  const [language, setLanguage] = useState<"en" | "tr">("en");
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"sent" | "failed" | null>(null);
  const [walletResult, setWallet] = useState<{ owner: string; data: Wallet } | null>(null);
  const [walletError, setWalletError] = useState(false);
  const [revision, setRevision] = useState(0);
  const t = strings[language];
  const formatter = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });

  useEffect(() => {
    if (localStorage.getItem("equra-language") === "tr") setLanguage("tr");
    const listener = supabase?.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener?.data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const userId = session?.user.id;
  const wallet = walletResult && walletResult.owner === userId ? walletResult.data : null;
  useEffect(() => {
    let active = true;
    setWallet(null);
    setWalletError(false);
    if (userId && supabase) {
      void supabase.rpc("my_test_wallet").then(({ data, error }) => {
        if (!active) return;
        setWalletError(Boolean(error));
        if (!error) setWallet({ owner: userId, data: data as Wallet });
      });
    }
    return () => { active = false; };
  }, [userId, revision]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: window.location.origin }
      });
      setNotice(error ? "failed" : "sent");
    } catch {
      setNotice("failed");
    } finally {
      setBusy(false);
    }
  }

  const total = wallet && buckets.reduce((sum, bucket) => sum + BigInt(wallet.totals[bucket]), 0n);

  return <>
    <header className="navigation"><div className="nav-inner">
      <a className="brand" href="/"><span className="mark" aria-hidden="true">Q</span> equra</a>
      <div className="nav-actions">
        <a href="#study">{t.study}</a>
        {supabase && <a href="#market">{t.market}</a>}
        <a href="#account">{t.account}</a>
        <button aria-label={t.language + " / Language"} onClick={() => {
          const next = language === "en" ? "tr" : "en";
          setLanguage(next);
          localStorage.setItem("equra-language", next);
        }}>{t.opposite}</button>
      </div>
    </div></header>
    <main className="shell">
      <section className="intro">
        <span className="eyebrow">{t.beta}</span>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
      </section>
      <StudyRooms language={language} />
      <div className="grid">
        <section className="card wallet" aria-labelledby="wallet-title">
          <div className="section-head"><h2 id="wallet-title">{t.wallet}</h2><span>{t.test}</span></div>
          <div className="balance">
            <span>{t.balance}</span>
            <div>{session && total !== null ? formatEq(String(total), formatter) : "—"} <small>EQ</small></div>
          </div>
          <dl>
            {[...buckets, "withdrawable" as const].map(bucket => <div key={bucket}>
              <dt>{t[bucket]}</dt><dd>{session && wallet ? formatEq(wallet.totals[bucket], formatter) + " EQ" : "—"}</dd>
            </div>)}
          </dl>
          <p className="subtle">{t.walletNote}</p>
          {!session && <p className="subtle">{t.empty}</p>}
        </section>
        <div className="side">
          <section className="card" id="account">
            <h2>{t.account}</h2>
            {session ? <>
              <p className="account-email">{session.user.email}</p>
              <button onClick={async () => {
                setNotice(null);
                const result = await supabase?.auth.signOut();
                if (result?.error) setNotice("failed");
              }}>{t.signOut}</button>
            </> : <form onSubmit={signIn}>
              {!supabase && <p className="subtle">{t.offline}</p>}
              <label htmlFor="email">{t.email}</label>
              <input id="email" autoComplete="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required disabled={!supabase} />
              <button className="primary" disabled={!supabase || busy}>{t.send}</button>
            </form>}
            {notice && <p role="status">{t[notice]}</p>}
          </section>
          <section className="card" aria-labelledby="activity-title">
            <div className="section-head"><h2 id="activity-title">{t.activity}</h2>
              {session && <button onClick={() => setRevision(n => n + 1)}>{t.refresh}</button>}
            </div>
            {session && walletError ? <p role="status" className="subtle">{t.unavailable}</p>
              : session && !wallet ? <p role="status" className="subtle">{t.pending}</p>
              : session && wallet?.events.length ? <ol className="events">{wallet.events.map(event => <li key={event.sequence}>
                  <span>{t[event.bucket]}<small>{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(event.occurred_at))}</small></span>
                  <strong>{formatEq(event.amount, formatter)} EQ</strong>
                </li>)}</ol>
              : <p className="subtle">{t.noActivity}</p>}
          </section>
        </div>
      </div>
      {supabase && <ContentMarket key={session?.user.id ?? "visitor"} client={supabase} session={session}
        language={language} onWalletChange={() => setRevision(n => n + 1)} />}
      {session && supabase && <Lessons key={session.user.id} client={supabase} userId={session.user.id}
        language={language} accessToken={session.access_token} onWalletChange={() => setRevision(n => n + 1)} />}
    </main>
  </>;
}
