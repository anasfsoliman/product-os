import { createSeed } from "./seed.ts";
import { newFeature, generateTodos } from "./domain.ts";
export const DEMO_STORAGE = "product-os:public-demo:v1";
export function isDemoPath(path: string) {
  return path === "/demo" || path.startsWith("/demo/");
}
export function demoSeed() {
  const state = createSeed();
  state.features.push(newFeature("Sample returns portal", ""));
  state.todos = generateTodos(state).map(t=>({...t, source:"Notion (simulated)"}));
  return state;
}
export function assertProductionAccess() {
  if (typeof window !== "undefined" && isDemoPath(window.location.pathname))
    throw Error("Real API access is disabled in Demo Mode.");
}
