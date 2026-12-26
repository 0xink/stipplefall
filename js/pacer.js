/** Caps a requestAnimationFrame loop at `fps` on any screen refresh rate, keeping the right average. */
export function createPacer() {
  let due = 0;
  return (now, fps) => {
    if (now < due - 1) return false;
    due = Math.max(due + 1000 / fps, now);
    return true;
  };
}
