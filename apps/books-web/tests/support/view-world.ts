import { Window } from "happy-dom";
import { type ReactElement, act } from "react";

const page = new Window();
Object.assign(globalThis, {
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const { createRoot } = await import("react-dom/client");

export function startView() {
  const root = createRoot(document.createElement("div"));
  const show = (next: ReactElement) =>
    act(() => {
      root.render(next);
    });
  return {
    show,
    stop: () =>
      act(() => {
        root.unmount();
      }),
    act,
  };
}
