import { useSyncExternalStore } from "react";
import { createBenderStore } from "../storage/bender";

export const benderStore = createBenderStore();

export function useBenderSettings() {
  return useSyncExternalStore(benderStore.subscribe, benderStore.get);
}
