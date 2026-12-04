"use client";

import { useEffect, useState } from "react";
import { roomPhase, studyRooms, type StudyRoom } from "./schedule";
import { LoFi } from "./lofi";

const strings = {
  tr: {
    heading: "Çalışma odaları", info: "Bir oda seç ve ortak çalışma döngüsüne katıl.",
    together: "Serbest çalışma", timed: "Pomodoro", rest: "Mola", focus: "Çalışma",
    open: "Serbest oturum", loading: "Sayaç eşitleniyor", local: "Sunucu saati alınamadı. Cihaz saati kullanılıyor.",
    join: "Odaya katıl", leave: "Odadan çık", active: "Odadasın", unscheduled: "Sabit zamanlayıcı yok."
  },
  en: {
    heading: "Study rooms", info: "Choose a room and join its shared study cycle.",
    together: "Study Together", timed: "Pomodoro", rest: "Break", focus: "Study",
    open: "Open session", loading: "Syncing the clock", local: "Server time is unavailable. Using your device clock.",
    join: "Join room", leave: "Leave room", active: "In room", unscheduled: "No fixed timer."
  }
};

function useStudyClock() {
  const [reading, setReading] = useState<{ now: number; synced: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let reference = { now: Date.now(), sampledAt: performance.now(), synced: false };
    const update = () => setReading({
      now: reference.now + performance.now() - reference.sampledAt,
      synced: reference.synced
    });
    const sync = async () => {
      const started = performance.now();
      try {
        const response = await fetch("/api/study-clock", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const { now } = await response.json();
        if (controller.signal.aborted || !Number.isFinite(now)) return;
        reference = { now, sampledAt: (started + performance.now()) / 2, synced: true };
        update();
      } catch {
        // Keep the last clock reference when connectivity is interrupted.
      }
    };
    update();
    void sync();
    const ticker = window.setInterval(update, 1000);
    const resync = window.setInterval(sync, 60_000);
    return () => {
      controller.abort();
      clearInterval(ticker);
      clearInterval(resync);
    };
  }, []);
  return reading;
}

function formatTime(seconds: number) {
  const twoDigits = (value: number) => String(value).padStart(2, "0");
  return twoDigits(Math.floor(seconds / 60)) + ":" + twoDigits(seconds % 60);
}

export function StudyRooms({ language }: { language: keyof typeof strings }) {
  const t = strings[language];
  const clock = useStudyClock();
  const [selected, setSelected] = useState<StudyRoom["id"] | null>(null);

  return <section id="study" className="card study-rooms" aria-labelledby="study-title">
    <h2 id="study-title">{t.heading}</h2>
    <p className="subtle">{t.info}</p>
    {clock && !clock.synced && <p className="subtle">{t.local}</p>}
    <ul className="study-grid">
      {studyRooms.map(room => {
        const isOpen = room.id === "together";
        const active = selected === room.id;
        const current = clock && roomPhase(room, clock.now);
        const name = isOpen ? t.together : t.timed + " " + room.id.replace("-", "/");
        return <li key={room.id}>
          <h3>{name}</h3>
          <p className="subtle">{isOpen ? t.unscheduled : room.breakMinutes + " / " + room.focusMinutes + (language === "tr" ? " dk" : " min")}</p>
          <div className="study-state">
            <span>{current ? t[current.phase] : isOpen ? t.open : t.loading}</span>
            {!isOpen && <span role="timer" className="study-clock">{current ? formatTime(current.seconds) : "—"}</span>}
          </div>
          <button aria-label={(active ? t.leave : t.join) + " · " + name}
            className={active ? "primary" : undefined}
            onClick={() => setSelected(active ? null : room.id)}>{active ? t.leave : t.join}</button>
          {active && <span className="study-active" role="status">{t.active}</span>}
        </li>;
      })}
    </ul>
    {selected && clock && <LoFi language={language} now={clock.now} />}
  </section>;
}
