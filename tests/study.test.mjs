import assert from "node:assert/strict";
import test from "node:test";
import { roomPhase, studyRooms } from "../app/study/schedule.ts";

test("study schedules switch at the same UTC boundaries for every client", () => {
  const start = Date.UTC(2027, 0, 1);
  const [short, long, together] = studyRooms;
  assert.deepEqual(roomPhase(short, start), { phase: "rest", seconds: 900 });
  assert.deepEqual(roomPhase(short, start + 15 * 60_000 - 1), { phase: "rest", seconds: 1 });
  assert.deepEqual(roomPhase(short, start + 15 * 60_000), { phase: "focus", seconds: 2700 });
  assert.deepEqual(roomPhase(short, start + 60 * 60_000), { phase: "rest", seconds: 900 });
  assert.deepEqual(roomPhase(long, start + 30 * 60_000), { phase: "focus", seconds: 5400 });
  assert.deepEqual(roomPhase(together, start), { phase: "open", seconds: 0 });
});
