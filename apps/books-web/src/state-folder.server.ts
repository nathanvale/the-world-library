import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

export function booksWebState(): string {
  const xdgState = process.env.XDG_STATE_HOME ?? "";
  const stateHome = isAbsolute(xdgState)
    ? xdgState
    : join(homedir(), ".local/state");
  return join(stateHome, "nathanvale.com/books-web");
}
