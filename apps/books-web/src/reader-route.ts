import type { Household } from "./reader-assertion";

export function readerRoute(
  request: Request,
  signedIn: boolean,
  household: Pick<Household, "publicOrigin">,
): Response | null {
  if (signedIn) return null;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.pathname.startsWith("/_serverFn")) {
    return new Response("Sign in to Bestie Books to go on.", { status: 401 });
  }
  return Response.redirect(
    `${household.publicOrigin}${url.pathname}${url.search}`,
    302,
  );
}
