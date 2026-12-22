/** Person-visible product name. Internal ids, folders, and the executable stay on the old names. */
export const APP_DISPLAY_NAME = "Elevate OS";
/** Built-in assistant display name. The slug stays `my-bot`. */
export const ASSISTANT_DISPLAY_NAME = "Elevate OS";
/** Previous default assistant label stored by older installs. */
export const LEGACY_ASSISTANT_DISPLAY_NAME = "My Bot";
/** Halo mark used when the assistant has no user-chosen avatar. Elevation HFC already uses E. */
export const ASSISTANT_DEFAULT_AVATAR = "halo";
/** Previous default assistant avatar, the first letter of My Bot. Not in the avatar picker. */
export const LEGACY_ASSISTANT_AVATAR = "M";
/** Hosted Elevation website/portal, previously called Elevate-OS. */
export const WEB_OS_DISPLAY_NAME = "Elevate Web OS";
/** Windows userData folder under %APPDATA%. Must not follow the display name. */
export const USER_DATA_FOLDER_NAME = "My Bot";
/** Start Menu / Desktop shortcut label. productName stays "My Bot". */
export const SHORTCUT_DISPLAY_NAME = "Elevate OS";

/** Map a stored assistant label to what the UI should show. Custom names stay. */
export function assistantDisplayName(stored?: string | null): string {
  const name = stored?.trim() ?? "";
  if (!name || name === LEGACY_ASSISTANT_DISPLAY_NAME) return ASSISTANT_DISPLAY_NAME;
  return name;
}

/** Map a stored assistant avatar. A user-chosen picture, colour, or symbol stays. */
export function assistantAvatar(stored?: string | null): string {
  const value = stored?.trim() ?? "";
  if (!value || value === LEGACY_ASSISTANT_AVATAR || value === ASSISTANT_DEFAULT_AVATAR) return ASSISTANT_DEFAULT_AVATAR;
  return value;
}

/** True when this avatar should draw as the Halo mark with an empty centre. */
export function isHaloAvatar(value?: string | null): boolean {
  return (value?.trim() ?? "") === ASSISTANT_DEFAULT_AVATAR;
}
