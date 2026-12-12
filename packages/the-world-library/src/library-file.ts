import { createHash, randomBytes } from "node:crypto";
import { link, open, rename, stat, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  type FastDownloadLink,
  type MembershipKey,
  type Milliseconds,
  type RecordDigest,
  parseMilliseconds,
  redactMembershipKey,
  requestSignal,
} from "./fast-download.ts";

const bytesTag: unique symbol = Symbol("Bytes");

type Bytes = {
  readonly [bytesTag]: true;
  readonly value: number;
};

type DestinationKind =
  | { readonly kind: "new-file"; readonly path: string }
  | { readonly kind: "existing-file"; readonly path: string }
  | { readonly kind: "directory"; readonly path: string }
  | { readonly kind: "invalid"; readonly message: string };

type ConflictPolicy = "refuse" | "overwrite";

type StagedLibraryFile = {
  readonly kind: "staged";
  readonly tempPath: string;
  readonly destinationPath: string;
  readonly bytes: Bytes;
  readonly digest: RecordDigest;
};

export type StageLibraryFileFailure =
  | { readonly kind: "destination-exists"; readonly message: string }
  | { readonly kind: "digest-mismatch"; readonly message: string }
  | { readonly kind: "invalid-input"; readonly message: string }
  | { readonly kind: "upstream-refused"; readonly message: string }
  | { readonly kind: "network-failed"; readonly message: string };

type StageLibraryFileResult = StagedLibraryFile | StageLibraryFileFailure;

type StageLibraryFileRequest = {
  readonly downloadLink: FastDownloadLink;
  readonly expectedDigest: RecordDigest;
  readonly outPath: string;
  readonly conflictPolicy: ConflictPolicy;
  readonly membershipKey?: MembershipKey | undefined;
  readonly downloadTimeoutMs?: Milliseconds | undefined;
  readonly signal?: AbortSignal | undefined;
};

function createBytes(value: number): Bytes {
  return { [bytesTag]: true, value };
}

function defaultDownloadTimeout(): Milliseconds {
  const parsed = parseMilliseconds(300_000);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

const DEFAULT_DOWNLOAD_TIMEOUT = defaultDownloadTimeout();

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code: unknown = Object.hasOwn(error, "code")
    ? Reflect.get(error, "code")
    : undefined;
  return typeof code === "string" ? code : undefined;
}

function errorText(error: unknown, membershipKey?: MembershipKey): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "request failed";
  return redactMembershipKey(raw, membershipKey);
}

export async function inspectDestinationPath(
  rawOutPath: string,
): Promise<DestinationKind> {
  const trimmed = rawOutPath.trim();
  if (trimmed === "") {
    return {
      kind: "invalid",
      message: "Destination path must not be empty.",
    };
  }
  const absolute = resolve(trimmed);
  try {
    const info = await stat(absolute);
    if (info.isDirectory()) {
      return { kind: "directory", path: absolute };
    }
    return { kind: "existing-file", path: absolute };
  } catch (error) {
    if (errorCode(error) !== "ENOENT") {
      return {
        kind: "invalid",
        message: `Destination path is not accessible: ${errorText(error)}`,
      };
    }
  }
  const parent = dirname(absolute);
  try {
    const parentInfo = await stat(parent);
    if (!parentInfo.isDirectory()) {
      return {
        kind: "invalid",
        message: `Destination parent is not a directory: ${parent}`,
      };
    }
  } catch {
    return {
      kind: "invalid",
      message: `Destination parent directory does not exist: ${parent}`,
    };
  }
  return { kind: "new-file", path: absolute };
}

function stripControlCharacters(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("");
}

function sanitizeFileName(raw: string): string | undefined {
  const stripped = raw.replaceAll("\\", "/");
  const leaf = stripControlCharacters(basename(stripped)).trim();
  if (leaf === "" || leaf === "." || leaf === "..") return undefined;
  return leaf;
}

function filenameFromContentDisposition(
  header: string | null,
): string | undefined {
  if (header === null || header.trim() === "") return undefined;
  const extended = /filename\*\s*=\s*(?:utf-8''|UTF-8'')([^;]+)/i.exec(header);
  if (extended?.[1] !== undefined) {
    try {
      const clean = sanitizeFileName(decodeURIComponent(extended[1].trim()));
      if (clean !== undefined) return clean;
    } catch {
      const clean = sanitizeFileName(extended[1].trim());
      if (clean !== undefined) return clean;
    }
  }
  const quoted = /filename\s*=\s*"([^"]+)"/i.exec(header);
  if (quoted?.[1] !== undefined) {
    return sanitizeFileName(quoted[1]);
  }
  const bare = /filename\s*=\s*([^;\s]+)/i.exec(header);
  if (bare?.[1] !== undefined) {
    return sanitizeFileName(bare[1]);
  }
  return undefined;
}

function filenameFromUrl(downloadUrl: string): string | undefined {
  try {
    const parsed = new URL(downloadUrl);
    const segments = parsed.pathname.split("/").filter((part) => part !== "");
    const last = segments.at(-1);
    if (last === undefined) return undefined;
    try {
      return sanitizeFileName(decodeURIComponent(last));
    } catch {
      return sanitizeFileName(last);
    }
  } catch {
    return undefined;
  }
}

export function resolveDestinationFileName(options: {
  readonly contentDisposition: string | null;
  readonly downloadUrl: string;
  readonly expectedDigest: RecordDigest;
}): string {
  return (
    filenameFromContentDisposition(options.contentDisposition) ??
    filenameFromUrl(options.downloadUrl) ??
    options.expectedDigest.value
  );
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function safeUnlink(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch {
    return;
  }
}

async function streamToTempFile(options: {
  readonly response: Response;
  readonly tempPath: string;
}): Promise<{ readonly bytes: Bytes; readonly md5: string }> {
  const handle = await open(options.tempPath, "wx");
  const hasher = createHash("md5");
  let byteCount = 0;
  try {
    if (options.response.body !== null) {
      const reader = options.response.body.getReader();
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          const value: unknown = chunk.value;
          if (!(value instanceof Uint8Array)) {
            throw new Error("Unexpected non-binary chunk in download stream.");
          }
          hasher.update(value);
          await handle.write(value);
          byteCount += value.byteLength;
        }
      } finally {
        reader.releaseLock();
      }
    }
    await handle.sync();
  } finally {
    await handle.close();
  }
  return { bytes: createBytes(byteCount), md5: hasher.digest("hex") };
}

export async function stageLibraryFile(
  request: StageLibraryFileRequest,
): Promise<StageLibraryFileResult> {
  const inspected = await inspectDestinationPath(request.outPath);
  if (inspected.kind === "invalid") {
    return { kind: "invalid-input", message: inspected.message };
  }
  if (
    inspected.kind === "existing-file" &&
    request.conflictPolicy === "refuse"
  ) {
    return {
      kind: "destination-exists",
      message: `Destination path already exists: ${inspected.path}. Pass --overwrite to replace it.`,
    };
  }

  const timeout = request.downloadTimeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT;
  let response: Response;
  try {
    response = await fetch(request.downloadLink.value, {
      method: "GET",
      redirect: "follow",
      signal: requestSignal({ timeout, outerSignal: request.signal }),
    });
  } catch (error) {
    return {
      kind: "network-failed",
      message: `Library file download failed: ${errorText(error, request.membershipKey)}`,
    };
  }

  if (!response.ok) {
    await response.body?.cancel();
    return {
      kind: "upstream-refused",
      message: `Download server returned HTTP ${String(response.status)}.`,
    };
  }

  const destinationPath =
    inspected.kind === "directory"
      ? join(
          inspected.path,
          resolveDestinationFileName({
            contentDisposition: response.headers.get("content-disposition"),
            downloadUrl: response.url || request.downloadLink.value,
            expectedDigest: request.expectedDigest,
          }),
        )
      : inspected.path;

  if (
    inspected.kind === "directory" &&
    dirname(destinationPath) !== inspected.path
  ) {
    await response.body?.cancel();
    return {
      kind: "invalid-input",
      message: "Derived filename escaped the destination directory.",
    };
  }

  if (
    request.conflictPolicy === "refuse" &&
    (await fileExists(destinationPath))
  ) {
    await response.body?.cancel();
    return {
      kind: "destination-exists",
      message: `Destination path already exists: ${destinationPath}. Pass --overwrite to replace it.`,
    };
  }

  const tempPath = join(
    dirname(destinationPath),
    `.the-world-library-${randomBytes(8).toString("hex")}.tmp`,
  );

  try {
    const written = await streamToTempFile({ response, tempPath });
    if (written.md5 !== request.expectedDigest.value) {
      await safeUnlink(tempPath);
      return {
        kind: "digest-mismatch",
        message: `Downloaded file digest mismatch: expected ${request.expectedDigest.value}, got ${written.md5}.`,
      };
    }
    return {
      kind: "staged",
      tempPath,
      destinationPath,
      bytes: written.bytes,
      digest: request.expectedDigest,
    };
  } catch (error) {
    await safeUnlink(tempPath);
    return {
      kind: "network-failed",
      message: `Library file download failed while streaming: ${errorText(error, request.membershipKey)}`,
    };
  }
}

async function syncParentDirectory(directory: string): Promise<void> {
  try {
    const handle = await open(directory, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    return;
  }
}

export async function commitLibraryFile(options: {
  readonly tempPath: string;
  readonly destinationPath: string;
  readonly conflictPolicy: ConflictPolicy;
}): Promise<void> {
  if (options.conflictPolicy === "overwrite") {
    await rename(options.tempPath, options.destinationPath);
  } else {
    await link(options.tempPath, options.destinationPath);
    await safeUnlink(options.tempPath);
  }
  await syncParentDirectory(dirname(options.destinationPath));
}

export async function discardLibraryFile(tempPath: string): Promise<void> {
  await safeUnlink(tempPath);
}

export async function readLibraryFileDigest(
  destinationPath: string,
): Promise<string> {
  const handle = await open(destinationPath, "r");
  const hasher = createHash("md5");
  const buffer = Buffer.allocUnsafe(65_536);
  try {
    for (;;) {
      const read = await handle.read(buffer, 0, buffer.length, null);
      if (read.bytesRead === 0) break;
      hasher.update(buffer.subarray(0, read.bytesRead));
    }
  } finally {
    await handle.close();
  }
  return hasher.digest("hex");
}

export async function readDestinationLibraryFile(
  out: string,
  md5: string,
): Promise<{
  readonly md5: string;
  readonly path: string;
  readonly bytes: number;
} | null> {
  const destination = await inspectDestinationPath(out);
  if (destination.kind !== "existing-file") return null;
  const onDisk = await readLibraryFileDigest(destination.path);
  if (onDisk !== md5.trim().toLowerCase()) return null;
  const { size } = await stat(destination.path);
  return { md5: onDisk, path: destination.path, bytes: size };
}
