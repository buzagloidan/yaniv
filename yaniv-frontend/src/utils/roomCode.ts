/** Room codes are 6 digits; tables created before the switch keep 4-digit codes until they close. */
export const ROOM_CODE_LENGTH = 6;
const LEGACY_ROOM_CODE_LENGTH = 4;

export function isValidRoomCode(code: string): boolean {
  return /^\d+$/.test(code) && (code.length === ROOM_CODE_LENGTH || code.length === LEGACY_ROOM_CODE_LENGTH);
}
