import { isRecord } from "./book-card";

export type Reader = {
  readonly id: string;
  readonly name: string;
  readonly email: string;
};

export type Household = {
  readonly teamDomain: string;
  readonly audience: string;
  readonly publicOrigin: string;
  readonly readers: readonly Reader[];
};

export type AccessCheck = {
  readonly keys: readonly unknown[];
  readonly audience: string;
  readonly issuer: string;
  readonly nowSeconds: number;
};

const readerIdPattern = /^[a-z]{1,20}$/;
const teamDomainPattern = /^[a-z0-9-]+\.cloudflareaccess\.com$/;

function readerFrom(value: unknown, index: number): Reader {
  const at = `readers[${String(index)}]`;
  if (!isRecord(value)) throw new Error(`${at} must be an object`);
  const { id, name, email } = value;
  if (typeof id !== "string" || !readerIdPattern.test(id)) {
    throw new Error(`${at}.id must be lowercase letters, such as "melanie"`);
  }
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error(`${at}.name must be the name to greet`);
  }
  if (typeof email !== "string" || !email.includes("@")) {
    throw new Error(`${at}.email must be the email the reader signs in with`);
  }
  return { id, name: name.trim(), email: email.trim().toLowerCase() };
}

export function householdFrom(value: unknown): Household {
  if (!isRecord(value)) throw new Error("the household file must be JSON");
  const { teamDomain, audience, publicOrigin, readers } = value;
  if (typeof teamDomain !== "string" || !teamDomainPattern.test(teamDomain)) {
    throw new Error(
      'teamDomain must be the Access team domain, such as "team.cloudflareaccess.com"',
    );
  }
  if (typeof audience !== "string" || !/^[0-9a-f]{64}$/.test(audience)) {
    throw new Error("audience must be the Access application AUD tag");
  }
  if (
    typeof publicOrigin !== "string" ||
    !publicOrigin.startsWith("https://")
  ) {
    throw new Error(
      "publicOrigin must be the https address readers sign in at",
    );
  }
  if (!Array.isArray(readers) || readers.length === 0) {
    throw new Error("readers must list at least one reader");
  }
  return {
    teamDomain,
    audience,
    publicOrigin: publicOrigin.replace(/\/$/, ""),
    readers: readers.map(readerFrom),
  };
}

export function readerFor(household: Household, email: string): Reader | null {
  const wanted = email.toLowerCase();
  return household.readers.find((reader) => reader.email === wanted) ?? null;
}

function base64urlBytes(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (letter) => letter.charCodeAt(0));
}

function jsonPart(text: string): unknown {
  const bytes = base64urlBytes(text);
  if (bytes === null) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function signingKey(keys: readonly unknown[], kid: unknown): JsonWebKey | null {
  const found = keys.find((key) => isRecord(key) && key.kid === kid);
  if (!isRecord(found)) return null;
  const { n, e } = found;
  if (found.kty !== "RSA" || typeof n !== "string" || typeof e !== "string") {
    return null;
  }
  return { kty: "RSA", n, e };
}

function claimedEmail(claims: unknown, check: AccessCheck): string | null {
  if (!isRecord(claims)) return null;
  const audiences: unknown[] = Array.isArray(claims.aud)
    ? claims.aud
    : [claims.aud];
  if (!audiences.includes(check.audience)) return null;
  if (claims.iss !== check.issuer) return null;
  if (typeof claims.exp !== "number" || claims.exp <= check.nowSeconds) {
    return null;
  }
  if (typeof claims.nbf === "number" && claims.nbf > check.nowSeconds + 60) {
    return null;
  }
  return typeof claims.email === "string" ? claims.email.toLowerCase() : null;
}

export async function accessEmail(
  assertion: string,
  check: AccessCheck,
): Promise<string | null> {
  const [head = "", body = "", signature = "", ...rest] = assertion.split(".");
  if (rest.length > 0) return null;
  const header = jsonPart(head);
  const signatureBytes = base64urlBytes(signature);
  if (!isRecord(header) || header.alg !== "RS256" || signatureBytes === null) {
    return null;
  }
  const jwk = signingKey(check.keys, header.kid);
  if (jwk === null) return null;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, [
    "verify",
  ]);
  const signed = await crypto.subtle.verify(
    algorithm,
    key,
    signatureBytes,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return signed ? claimedEmail(jsonPart(body), check) : null;
}
