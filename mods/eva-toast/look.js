// What each notification level looks like: plate kanji, its English word, and
// color names from eva.js `C` (kept as names so this file loads without gpui).
// Red is for warnings only; error blinks while MOTION is on.
const LOOK = {
  error: {
    kanji: "警告",
    word: "ALERT",
    plate: "red",
    ink: "white",
    blink: true,
  },
  warning: {
    kanji: "注意",
    word: "CAUTION",
    plate: "red",
    ink: "white",
    blink: false,
  },
  success: {
    kanji: "完了",
    word: "CLEAR",
    plate: "green",
    ink: "ink",
    blink: false,
  },
  info: {
    kanji: "通報",
    word: "NOTICE",
    plate: "purple",
    ink: "white",
    blink: false,
  },
};

export const look = (level) => ({ ...(LOOK[level] ?? LOOK.info) });

// Herdr's "<machine> needs login; run hc machine login <machine>" body, as the
// shipped toast reads it.
export function loginCommand(body) {
  const m =
    /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(
      body ?? "",
    );
  return m ? { machine: m[1], command: `hc machine login ${m[1]}` } : null;
}

// How long a toast stays up, in ms. Herdr's own defaults are 8 s and 5 s.
const STAY = { error: 15000, warning: 15000 };
const STAY_OTHERS = 10000;

// Herdr fixes a toast's closing time when it opens, so the only way to keep one
// up longer is to post it again with a timeout. Null when it already has one.
export function repost({ overlay: _overlay, ...note }) {
  if (typeof note.timeout === "number") return null;
  return { ...note, timeout: STAY[note.level] ?? STAY_OTHERS };
}

// Longer than this means "until closed" (the update notice): no countdown.
const LONGEST_COUNTDOWN = 60000;

export const countsDown = (timeout) => timeout <= LONGEST_COUNTDOWN;

// How much of its time a toast has left, 1 to 0.
export const shareLeft = (timeout, elapsed) =>
  Math.max(0, 1 - elapsed / timeout);
