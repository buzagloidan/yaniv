export const DEFAULTS = {
  YANIV_THRESHOLD: 7,
  MAX_PLAYERS: 4,
  MIN_PLAYERS: 2,
  // Players are eliminated if they exceed this score; multiples of RESET_SCORE_AT drop by one step
  SCORE_LIMIT: 200,
  // Every multiple of this value triggers a score drop of one step (e.g. 200→150, 150→100, 100→50, 50→0)
  RESET_SCORE_AT: 50,
  PENALTY_ASSAF: 30,
  TURN_TIMEOUT_SECONDS: 15,
  INITIAL_CARD_COUNT: 5,
  RECONNECT_WINDOW_MS: 30_000,
  BETWEEN_ROUNDS_DELAY_MS: 6_000,
  GAME_OVER_LINGER_MS: 60_000,
  MAX_CHAT_LENGTH: 200,
  // After this many turn timeouts in a single round, the player is eliminated
  MAX_TIMEOUT_COUNT: 2,
  // Room codes
  // Room codes: 6 digits (900,000 codes). Older tables may still hold 4-digit codes.
  ROOM_CODE_MIN: 100_000,
  ROOM_CODE_MAX: 999_999,
  // A table gives its room code back after this long without lobby/game activity,
  // so the 9,000-code space never runs out. Per table status.
  ROOM_CODE_RELEASE_AFTER_MS: {
    cancelled: 0,
    finished: 60 * 60 * 1000,           // tables reset to 'waiting' 15s after game over
    waiting: 3 * 60 * 60 * 1000,
    in_progress: 12 * 60 * 60 * 1000,   // >99% of games finish in under an hour
  },
  // Session KV
  SESSION_TTL_SECONDS: 86_400,
  WS_TICKET_TTL_SECONDS: 60,
  // Bot players
  BOT_THINK_MS: 1_400,           // delay before bot acts (feels natural)
  // Window (ms) for a player to accept a הדבקה (same-rank deck draw) before auto-decline
  HADABAKA_WINDOW_MS: 2_000,
  BOT_NAMES: [
    'נועם 🤖', 'יעל 🤖', 'עידו 🤖', 'תמר 🤖', 'איתן 🤖', 'שירה 🤖', 'דניאל 🤖', 'מאיה 🤖',
    'עומר 🤖', 'ליאור 🤖', 'רון 🤖', 'נועה 🤖', 'יונתן 🤖', 'מיכל 🤖', 'אלון 🤖', 'רותם 🤖',
    'אריאל 🤖', 'גל 🤖', 'שקד 🤖', 'תום 🤖', 'אביגיל 🤖', 'דביר 🤖', 'עדן 🤖', 'רועי 🤖',
    'סיון 🤖', 'עומרי 🤖', 'ליה 🤖', 'עדי 🤖', 'אופיר 🤖', 'לירון 🤖', 'נטע 🤖', 'עמית 🤖',
    'יובל 🤖', 'טל 🤖', 'הדר 🤖', 'אלמוג 🤖', 'בר 🤖', 'גיא 🤖', 'נעמה 🤖', 'דפנה 🤖',
    'אלעד 🤖', 'שי 🤖', 'קורל 🤖', 'יפתח 🤖', 'זיו 🤖', 'אייל 🤖', 'רז 🤖', 'תהל 🤖', 'מור 🤖',
  ] as readonly string[],
  // How long after game_over before the table auto-resets for a new game
  TABLE_RESET_DELAY_MS: 15_000,
} as const;
