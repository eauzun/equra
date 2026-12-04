export const studyRooms = [
  { id: "15-45", breakMinutes: 15, focusMinutes: 45 },
  { id: "30-90", breakMinutes: 30, focusMinutes: 90 },
  { id: "together", breakMinutes: 0, focusMinutes: 0 }
] as const;

export type StudyRoom = typeof studyRooms[number];

// Both timed schedules use the same UTC reference. A refresh never restarts a cycle.
const epoch = Date.UTC(2026, 0, 1);

export function roomPhase(room: StudyRoom, now: number) {
  if (!room.focusMinutes) return { phase: "open", seconds: 0 } as const;
  const breakMs = room.breakMinutes * 60_000;
  const period = breakMs + room.focusMinutes * 60_000;
  const elapsed = ((now - epoch) % period + period) % period;
  const isBreak = elapsed < breakMs;
  return {
    phase: isBreak ? "rest" : "focus",
    seconds: Math.ceil(((isBreak ? breakMs : period) - elapsed) / 1000)
  } as const;
}
