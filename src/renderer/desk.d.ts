import type { DeskApi } from "../shared/api";

declare global {
  interface Window {
    hermesDesk: DeskApi;
  }
}

export {};
