"use client";

import { useEffect, useRef, useState } from "react";

const tracks = ["window-light", "late-library"] as const;
const trackSeconds = 12;
const labels = {
  en: { music: "Lo-fi playlist", station: "Room stream", first: "Window Light", second: "Late Library" },
  tr: { music: "Lo-fi listesi", station: "Oda yayını", first: "Pencere Işığı", second: "Gece Kütüphanesi" }
};

export function LoFi({ language, now }: { language: keyof typeof labels; now: number }) {
  const t = labels[language];
  const [choice, setChoice] = useState("station");
  const audio = useRef<HTMLAudioElement>(null);
  const position = Math.floor(now / 1000) % (trackSeconds * tracks.length);
  const stream = choice === "station";
  const track = stream ? tracks[Math.floor(position / trackSeconds)] : choice;
  const streamPosition = useRef(position);
  const wasPlaying = useRef(false);

  useEffect(() => { streamPosition.current = position; }, [position]);
  useEffect(() => {
    const player = audio.current;
    if (!player) return;
    function loaded() {
      if (!player) return;
      if (stream) player.currentTime = streamPosition.current % trackSeconds;
      if (wasPlaying.current) void player.play().catch(() => { wasPlaying.current = false; });
    }
    player.addEventListener("loadedmetadata", loaded);
    player.load();
    return () => player.removeEventListener("loadedmetadata", loaded);
  }, [stream, track]);

  return <div className="lofi">
    <label>{t.music}<select value={choice} onChange={e => setChoice(e.target.value)}>
      <option value="station">{t.station}</option>
      <option value={tracks[0]}>{t.first}</option>
      <option value={tracks[1]}>{t.second}</option>
    </select></label>
    <audio ref={audio} controls loop preload="metadata" src={"/lofi/" + track + ".wav"}
      aria-label={t.music}
      onPlay={event => {
        if (stream && !wasPlaying.current) event.currentTarget.currentTime = streamPosition.current % trackSeconds;
        wasPlaying.current = true;
      }}
      onPause={event => { if (event.currentTarget.readyState > 0) wasPlaying.current = false; }}
    />
  </div>;
}
