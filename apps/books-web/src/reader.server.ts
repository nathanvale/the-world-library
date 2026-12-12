import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import {
  type Household,
  type Reader,
  accessEmail,
  householdFrom,
  readerFor,
} from "./reader-assertion";

const keysLifetimeMilliseconds = 10 * 60_000;

function householdFile(): string {
  const given = process.env.BOOKS_WEB_HOUSEHOLD?.trim() ?? "";
  if (given.length > 0) return given;
  const xdgConfig = process.env.XDG_CONFIG_HOME ?? "";
  const configHome = isAbsolute(xdgConfig)
    ? xdgConfig
    : join(homedir(), ".config");
  return join(configHome, "nathanvale.com/books-web/household.json");
}

let household: Promise<Household> | null = null;

async function readHouseholdFile(): Promise<Household> {
  const file = householdFile();
  const found = Bun.file(file);
  if (!(await found.exists())) {
    throw new Error(
      `books-web has no household file at ${file}: write it with teamDomain, audience, publicOrigin and readers, or set BOOKS_WEB_HOUSEHOLD`,
    );
  }
  try {
    return householdFrom(await found.json());
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`books-web household file ${file}: ${why}`, {
      cause: error,
    });
  }
}

export function readHousehold(): Promise<Household> {
  household ??= readHouseholdFile();
  household.catch(() => {
    household = null;
  });
  return household;
}

type KeySet = { readonly at: number; readonly keys: readonly unknown[] };
let keySet: KeySet | null = null;

async function accessKeys(teamDomain: string): Promise<readonly unknown[]> {
  if (keySet !== null && Date.now() - keySet.at < keysLifetimeMilliseconds) {
    return keySet.keys;
  }
  const answer = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!answer.ok) {
    throw new Error(
      `Cloudflare Access keys did not load (HTTP ${String(answer.status)})`,
    );
  }
  const body: unknown = await answer.json();
  const keys =
    typeof body === "object" && body !== null ? Reflect.get(body, "keys") : [];
  keySet = { at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return keySet.keys;
}

export function readerFromEnv(): string {
  return process.env.BOOKS_WEB_DEV_READER?.trim() ?? "";
}

export async function requestReader(request: Request): Promise<Reader | null> {
  const known = await readHousehold();
  const assertion = request.headers.get("cf-access-jwt-assertion") ?? "";
  if (assertion.length === 0) {
    const dev = readerFromEnv();
    return known.readers.find((reader) => reader.id === dev) ?? null;
  }
  const email = await accessEmail(assertion, {
    keys: await accessKeys(known.teamDomain),
    audience: known.audience,
    issuer: `https://${known.teamDomain}`,
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  return email === null ? null : readerFor(known, email);
}

export const readerFailure = "Sign in to Bestie Books to go on.";
