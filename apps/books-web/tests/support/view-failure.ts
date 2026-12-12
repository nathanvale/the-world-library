import axe from "axe-core";
import { Window } from "happy-dom";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Violation = { readonly id: string; readonly help: string };

const pageOnlyRules = [
  "color-contrast",
  "region",
  "landmark-one-main",
  "page-has-heading-one",
];

export async function viewFailures(view: ReactElement): Promise<string[]> {
  const window = new Window({ url: "http://localhost/" });
  try {
    const body = renderToStaticMarkup(view);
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
