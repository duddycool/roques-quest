export function createTimerState() {
  return {
    elapsedMs: 0,
    running: false,
    pausedByUser: false,
    pausedByDialogue: false,
  };
}

export function startTimer(timer) {
  return { ...timer, running: true, pausedByUser: false, pausedByDialogue: false };
}

export function setPauseUser(timer, paused) {
  return { ...timer, pausedByUser: Boolean(paused) };
}

export function setPauseDialogue(timer, paused) {
  return { ...timer, pausedByDialogue: Boolean(paused) };
}

export function tickTimer(timer, deltaMs) {
  if (!timer.running || timer.pausedByUser || timer.pausedByDialogue) return timer;
  const clamped = Math.max(0, Math.min(deltaMs, 250));
  return { ...timer, elapsedMs: timer.elapsedMs + clamped };
}

export function formatTimeMMSS(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
