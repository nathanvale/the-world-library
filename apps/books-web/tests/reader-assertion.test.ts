import { beforeAll, describe, expect, test } from "bun:test";
import {
  type AccessCheck,
  accessEmail,
  householdFrom,
  readerFor,
} from "../src/reader-assertion";

const rerun = "rerun: bun test apps/books-web/tests/reader-assertion.test.ts";
const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const audience = "a".repeat(64);
const issuer = "https://team.cloudflareaccess.com";
const now = 1_800_000_000;

type Keys = { readonly privateKey: CryptoKey; readonly publicJwk: unknown };
let signer: Keys;
let stranger: Keys;

async function newKeys(kid: string): Promise<Keys> {
  const pair = await crypto.subtle.generateKey(
    {
      ...algorithm,
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { privateKey: pair.privateKey, publicJwk: { ...jwk, kid } };
}

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function part(value: unknown): string {
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}

async function assertion(
  claims: Record<string, unknown>,
  options: {
    readonly key?: Keys;
    readonly header?: Record<string, unknown>;
  } = {},
): Promise<string> {
  const head = part(options.header ?? { alg: "RS256", kid: "k1" });
  const body = part(claims);
  const signature = await crypto.subtle.sign(
    algorithm,
    (options.key ?? signer).privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${base64url(new Uint8Array(signature))}`;
}

function goodClaims(): Record<string, unknown> {
  return {
    aud: [audience],
    iss: issuer,
    exp: now + 600,
    nbf: now - 10,
    email: "Melanie@Example.com",
  };
}

function check(): AccessCheck {
  return { keys: [signer.publicJwk], audience, issuer, nowSeconds: now };
}

beforeAll(async () => {
  signer = await newKeys("k1");
  stranger = await newKeys("k1");
});

describe("the Cloudflare Access assertion names the reader", () => {
  test("an assertion signed by Access, for this app, unexpired, gives its email in lower case", async () => {
    expect(
      await accessEmail(await assertion(goodClaims()), check()),
      rerun,
    ).toBe("melanie@example.com");
  });

  test("each broken condition alone turns the assertion away", async () => {
    const claims = goodClaims();
    const refused = await Promise.all([
      accessEmail(
        await assertion({ ...claims, aud: ["b".repeat(64)] }),
        check(),
      ),
      accessEmail(
        await assertion({
          ...claims,
          iss: "https://other.cloudflareaccess.com",
        }),
        check(),
      ),
      accessEmail(await assertion({ ...claims, exp: now }), check()),
      accessEmail(await assertion({ ...claims, nbf: now + 120 }), check()),
      accessEmail(await assertion({ ...claims, email: undefined }), check()),
      accessEmail(await assertion(claims, { key: stranger }), check()),
      accessEmail(
        await assertion(claims, { header: { alg: "RS256", kid: "k2" } }),
        check(),
      ),
      accessEmail(
        await assertion(claims, { header: { alg: "none", kid: "k1" } }),
        check(),
      ),
    ]);
    expect(refused, rerun).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  test("an assertion whose body was changed after signing is turned away", async () => {
    const [head, , signature] = (await assertion(goodClaims())).split(".");
    const forged = part({ ...goodClaims(), email: "nathan@example.com" });
    expect(
      await accessEmail(
        `${String(head)}.${forged}.${String(signature)}`,
        check(),
      ),
      rerun,
    ).toBeNull();
  });

  test("a single audience string is accepted like a list", async () => {
    const claims = { ...goodClaims(), aud: audience };
    expect(await accessEmail(await assertion(claims), check()), rerun).toBe(
      "melanie@example.com",
    );
  });

  test("text that is not an assertion is turned away without throwing", async () => {
    const found = await Promise.all(
      ["", "a.b", "a.b.c.d", "%%.%%.%%"].map((text) =>
        accessEmail(text, check()),
      ),
    );
    expect(found, rerun).toEqual([null, null, null, null]);
  });
});

describe("the household file", () => {
  const household = {
    teamDomain: "team.cloudflareaccess.com",
    audience,
    publicOrigin: "https://books.example.com/",
    readers: [
      { id: "melanie", name: "Melanie", email: "Melanie@Example.com" },
      { id: "nathan", name: "Nathan", email: "nathan@example.com" },
    ],
  };

  test("finds the reader by email whatever its case", () => {
    const known = householdFrom(household);
    expect(
      [
        readerFor(known, "MELANIE@example.com")?.id,
        readerFor(known, "nathan@example.com")?.name,
        readerFor(known, "someone@example.com"),
        known.publicOrigin,
      ],
      rerun,
    ).toEqual(["melanie", "Nathan", null, "https://books.example.com"]);
  });

  test("names what is wrong with a broken household file", () => {
    const problem = (value: unknown) => {
      try {
        householdFrom(value);
        return "accepted";
      } catch (error) {
        return error instanceof Error ? error.message.split(" ")[0] : "?";
      }
    };
    expect(
      [
        problem({ ...household, teamDomain: "example.com" }),
        problem({ ...household, audience: "short" }),
        problem({ ...household, publicOrigin: "http://books.example.com" }),
        problem({ ...household, readers: [] }),
        problem({
          ...household,
          readers: [{ ...household.readers[0], id: "Mel 1" }],
        }),
      ],
      rerun,
    ).toEqual([
      "teamDomain",
      "audience",
      "publicOrigin",
      "readers",
      "readers[0].id",
    ]);
  });
});
