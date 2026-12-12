import axe from "axe-core";
import { Window } from "happy-dom";
import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { type ReactElement, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Violation = { readonly id: string; readonly help: string };

const pageOnlyRules = [
  "color-contrast",
  "region",
  "landmark-one-main",
  "page-has-heading-one",
];

function pageRouter() {
  const root = createRootRoute();
  return createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
      createRoute({ getParentRoute: () => root, path: "/works/$md5" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
}

export function pageMarkup(view: ReactElement): string {
  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router: pageRouter(),
      children: view,
    }),
  );
}

export async function viewFailures(view: ReactElement): Promise<string[]> {
  const window = new Window({ url: "http://localhost/" });
  try {
    const body = pageMarkup(view);
    window.document.write(
      `<!doctype html><html lang="en"><head><title>Books</title></head><body>${body}</body></html>`,
    );
    window.eval(axe.source);
    const scanner = Reflect.get(window, "axe") as typeof axe;
    const result = await scanner.run("html", {
      rules: Object.fromEntries(
        pageOnlyRules.map((rule) => [rule, { enabled: false }]),
      ),
    });
    return result.violations.map(
      (violation: Violation) => `${violation.id}: ${violation.help}`,
    );
  } finally {
    await window.happyDOM.close();
  }
}
