"use client";

import { useEffect, useRef, useState } from "react";
import type { Room, Track as MediaTrack, Participant } from "livekit-client";

const copy = {
  en: {
    join: "Join video lesson", leave: "Leave call", connecting: "Connecting…",
    ready: "Connected", audio: "Enable playback", mic: "Microphone", camera: "Camera",
    share: "Share screen", failed: "Video is unavailable or a device could not be opened.",
    media_permission: "Video permission is required for your account.",
    outside_window: "Video opens five minutes before the lesson and closes at its end."
  },
  tr: {
    join: "Görüntülü derse katıl", leave: "Görüşmeden çık", connecting: "Bağlanıyor…",
    ready: "Bağlandı", audio: "Sesi oynat", mic: "Mikrofon", camera: "Kamera",
    share: "Ekran paylaş", failed: "Görüntülü görüşme kullanılamıyor veya aygıt açılamadı.",
    media_permission: "Hesabına görüntülü görüşme izni gerekiyor.",
    outside_window: "Görüşme dersten beş dakika önce açılır ve ders bitiminde kapanır."
  }
};

function TrackView({ track, label, local }: { track: MediaTrack; label: string; local: boolean }) {
  const view = useRef<HTMLVideoElement | HTMLAudioElement>(null);
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  return track.kind === "video"
    ? <video ref={view as React.RefObject<HTMLVideoElement>} autoPlay playsInline muted={local} aria-label={label} />
    : <audio ref={view as React.RefObject<HTMLAudioElement>} autoPlay />;
}

export function LessonMedia({ booking, accessToken, language }: {
  booking: string; accessToken: string; language: keyof typeof copy;
}) {
  const t = copy[language];
  const room = useRef<Room | null>(null);
  const attempt = useRef<AbortController | null>(null);
  const endTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [status, setStatus] = useState<"idle" | "connecting" | "ready">("idle");
  const [failure, setFailure] = useState<"failed" | "media_permission" | "outside_window" | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [tracks, setTracks] = useState<{ id: string; track: MediaTrack; local: boolean }[]>([]);
  const [devices, setDevices] = useState({ mic: false, camera: false, share: false });
  const [deviceBusy, setDeviceBusy] = useState(false);

  useEffect(() => () => {
    attempt.current?.abort();
    clearTimeout(endTimer.current);
    void room.current?.disconnect();
  }, []);

  function leave() {
    attempt.current?.abort();
    clearTimeout(endTimer.current);
    const current = room.current;
    room.current = null;
    void current?.disconnect();
    setTracks([]);
    setDevices({ mic: false, camera: false, share: false });
    setAudioBlocked(false);
    setStatus("idle");
  }

  async function join() {
    if (attempt.current && !attempt.current.signal.aborted) return;
    const controller = new AbortController();
    attempt.current = controller;
    setStatus("connecting");
    setFailure(null);
    try {
      const response = await fetch("/api/media/lesson", {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ booking })
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setFailure(body.error === "outside_window" || body.error === "media_permission" ? body.error : "failed");
        leave();
        return;
      }
      const { Room, RoomEvent, VideoPresets, AudioPresets, Track } = await import("livekit-client");
      if (controller.signal.aborted) return;
      const call = new Room({
        adaptiveStream: true, dynacast: true, disconnectOnPageLeave: true,
        videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        publishDefaults: { simulcast: true, dtx: true, audioPreset: AudioPresets.speech }
      });
      room.current = call;
      function updateTracks() {
        if (controller.signal.aborted || room.current !== call) return;
        const visible: typeof tracks = [];
        function collect(participant: Participant, local: boolean) {
          for (const pub of participant.trackPublications.values()) {
            if (pub.track && !pub.isMuted && (!local || pub.track.kind === Track.Kind.Video)) {
              visible.push({ id: pub.trackSid, track: pub.track, local });
            }
          }
        }
        collect(call.localParticipant, true);
        call.remoteParticipants.forEach(participant => collect(participant, false));
        setTracks(visible);
        setDevices({
          mic: call.localParticipant.isMicrophoneEnabled,
          camera: call.localParticipant.isCameraEnabled,
          share: call.localParticipant.isScreenShareEnabled
        });
      }
      call
        .on(RoomEvent.TrackSubscribed, updateTracks)
        .on(RoomEvent.TrackUnsubscribed, updateTracks)
        .on(RoomEvent.TrackMuted, updateTracks)
        .on(RoomEvent.TrackUnmuted, updateTracks)
        .on(RoomEvent.LocalTrackPublished, updateTracks)
        .on(RoomEvent.LocalTrackUnpublished, updateTracks)
        .on(RoomEvent.ParticipantDisconnected, updateTracks)
        .on(RoomEvent.AudioPlaybackStatusChanged, playing => setAudioBlocked(!playing))
        .on(RoomEvent.Disconnected, () => { if (room.current === call) leave(); });
      const deadline = performance.now() + body.remainingMs;
      await call.connect(body.url, body.token, { autoSubscribe: true });
      if (controller.signal.aborted) { await call.disconnect(); return; }
      const remaining = deadline - performance.now();
      if (remaining <= 0) { leave(); return; }
      endTimer.current = setTimeout(leave, remaining);
      updateTracks();
      setStatus("ready");
    } catch {
      if (!controller.signal.aborted) {
        setFailure("failed");
        leave();
      }
    }
  }

  async function toggle(source: keyof typeof devices) {
    const participant = room.current?.localParticipant;
    if (!participant || deviceBusy) return;
    setDeviceBusy(true);
    setFailure(null);
    try {
      if (source === "mic") await participant.setMicrophoneEnabled(!devices.mic);
      if (source === "camera") await participant.setCameraEnabled(!devices.camera);
      if (source === "share") await participant.setScreenShareEnabled(!devices.share);
    } catch {
      setFailure("failed");
    } finally {
      setDeviceBusy(false);
    }
  }

  return <div className="lesson-media">
    {status === "idle" && <button onClick={() => void join()}>{t.join}</button>}
    {status === "connecting" && <p role="status">{t.connecting}</p>}
    {status === "ready" && <>
      <p role="status">{t.ready}</p>
      <div className="lesson-video">{tracks.map(({ id, track, local }) =>
        <TrackView key={id} track={track} label={t.camera} local={local} />)}</div>
      <div className="lesson-actions">
        {(["mic", "camera", "share"] as const).map(source =>
          <button key={source} aria-pressed={devices[source]} disabled={deviceBusy}
            onClick={() => void toggle(source)}>{t[source]}</button>)}
        {audioBlocked && <button onClick={() => void room.current?.startAudio().catch(() => setFailure("failed"))}>{t.audio}</button>}
        <button onClick={leave}>{t.leave}</button>
      </div>
    </>}
    {failure && <p role="alert">{t[failure]}</p>}
  </div>;
}
