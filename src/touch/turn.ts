/** 演奏画面の向き。端末の回転とは別に、画面の中だけで回す。 */
export const TURN_LABELS = { none: "向き: そのまま", right: "向き: 右に90°", left: "向き: 左に90°" };
export type Turn = keyof typeof TURN_LABELS;
const ORDER: readonly Turn[] = ["none", "right", "left"];

export const parseTurn = (text: string | null): Turn | null => ORDER.find((turn) => turn === text) ?? null;
export const nextTurn = (turn: Turn): Turn => ORDER[(ORDER.indexOf(turn) + 1) % ORDER.length]!;
