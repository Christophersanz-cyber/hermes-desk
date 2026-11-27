import type { ConnectionState } from "./types";

export const CONNECTED: ConnectionState = "Connected";
export const NOT_CONNECTED: ConnectionState = "Not connected";

export function connectionState(on: boolean): ConnectionState {
  return on ? CONNECTED : NOT_CONNECTED;
}

export function laptopOfflineLabel(available: boolean): string | null {
  return available ? null : "Laptop offline";
}
