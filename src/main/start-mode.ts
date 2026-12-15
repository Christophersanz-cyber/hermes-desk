/** Opening at login should not steal focus: the app stays in the tray until someone opens it. */
export const HIDDEN_FLAG = "--hidden";
export const LOGIN_ARGS: readonly string[] = [HIDDEN_FLAG];

export function startsHidden(argv: readonly string[], openedAtLogin: boolean): boolean {
  return openedAtLogin || argv.includes(HIDDEN_FLAG);
}
