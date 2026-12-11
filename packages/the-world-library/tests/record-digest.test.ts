import { describe, expect, test } from "bun:test";
import {
  parseCollectionIndex,
  parseLibraryHost,
  parseMembershipKey,
  parseMilliseconds,
  parseRecordDigest,
  parseServerIndex,
  redactMembershipKey,
} from "../src/fast-download.ts";

const VALID_MD5 = "d6e1dc51a50726f00ec438af21952a45";
const SECRET_KEY = "member-secret-key+slash/equals=";

describe("fast-download input parsers and redaction", () => {
  test.each([
    ["lowercase 32-char hex", VALID_MD5, VALID_MD5],
    ["uppercase 32-char hex normalized", VALID_MD5.toUpperCase(), VALID_MD5],
    ["surrounding whitespace trimmed", `  ${VALID_MD5}  `, VALID_MD5],
  ] as const)("parseRecordDigest accepts %s", (_label, input, expected) => {
    const parsed = parseRecordDigest(input);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.value).toBe(expected);
    }
  });

  test.each([
    ["31 characters (below boundary)", "d6e1dc51a50726f00ec438af21952a4"],
    ["33 characters (above boundary)", `${VALID_MD5}a`],
    ["non-hex character", "g6e1dc51a50726f00ec438af21952a45"],
    ["empty string", ""],
  ] as const)("parseRecordDigest refuses %s", (_label, input) => {
    const parsed = parseRecordDigest(input);
    expect(parsed).toEqual({
      ok: false,
      message: "Invalid record digest: expected 32 hexadecimal characters.",
    });
  });

  test.each([
    ["https origin", "https://library.example"],
    ["http localhost with path", "http://127.0.0.1:8080/mirror"],
  ] as const)("parseLibraryHost accepts %s", (_label, input) => {
    const parsed = parseLibraryHost(input);
    expect(parsed.ok).toBe(true);
  });

  test.each([
    [
      "unsupported protocol",
      "ftp://library.example",
      "Invalid library host URL: protocol must be http or https.",
    ],
    [
      "embedded username",
      "https://user@library.example",
      "Invalid library host URL: embedded credentials are not allowed.",
    ],
    [
      "embedded password",
      "https://user:pass@library.example",
      "Invalid library host URL: embedded credentials are not allowed.",
    ],
    [
      "query string",
      "https://library.example/?foo=bar",
      "Invalid library host URL: query parameters and fragments are not allowed.",
    ],
    [
      "fragment",
      "https://library.example/#section",
      "Invalid library host URL: query parameters and fragments are not allowed.",
    ],
    [
      "malformed URL",
      "not-a-url",
      "Invalid library host URL: expected an http or https URL.",
    ],
    [
      "empty string",
      "   ",
      "Invalid library host URL: expected an http or https URL.",
    ],
  ] as const)(
    "parseLibraryHost refuses %s with its own message",
    (_label, input, expectedMessage) => {
      expect(parseLibraryHost(input)).toEqual({
        ok: false,
        message: expectedMessage,
      });
    },
  );

  test("parseCollectionIndex and parseServerIndex enforce both sides of 0 boundary", () => {
    expect(parseCollectionIndex(0).ok).toBe(true);
    expect(parseCollectionIndex(3).ok).toBe(true);
    expect(parseCollectionIndex(-1)).toEqual({
      ok: false,
      message: "Invalid collection index: expected an integer of 0 or greater.",
    });
    expect(parseCollectionIndex(1.5).ok).toBe(false);

    expect(parseServerIndex(0).ok).toBe(true);
    expect(parseServerIndex(2).ok).toBe(true);
    expect(parseServerIndex(-1)).toEqual({
      ok: false,
      message: "Invalid server index: expected an integer of 0 or greater.",
    });
    expect(parseServerIndex(0.5).ok).toBe(false);
  });

  test("parseMilliseconds enforces 1..2147483647 boundaries", () => {
    expect(parseMilliseconds(1).ok).toBe(true);
    expect(parseMilliseconds(2_147_483_647).ok).toBe(true);
    expect(parseMilliseconds(0).ok).toBe(false);
    expect(parseMilliseconds(-1).ok).toBe(false);
    expect(parseMilliseconds(2_147_483_648).ok).toBe(false);
    expect(parseMilliseconds(1.2).ok).toBe(false);
  });

  test("redactMembershipKey scrubs query param, raw key, and encoded key", () => {
    const parsedKey = parseMembershipKey(SECRET_KEY);
    expect(parsedKey.ok).toBe(true);
    if (!parsedKey.ok) return;
    const encoded = encodeURIComponent(SECRET_KEY);
    const input = `GET /dyn/api/fast_download.json?md5=${VALID_MD5}&key=${encoded} literal=${SECRET_KEY} other=?key=abc123`;
    const redacted = redactMembershipKey(input, parsedKey.value);
    expect(redacted).not.toContain(SECRET_KEY);
    expect(redacted).not.toContain(encoded);
    expect(redacted).not.toContain("abc123");
    expect(redacted).toContain("?key=[REDACTED]");
    expect(redacted).toContain("&key=[REDACTED]");
  });
});
