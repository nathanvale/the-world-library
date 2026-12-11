import { useState } from "react";
import { type BookCard, downloadFileName, readableSize } from "./book-card";
import { downloadBook } from "./book-server";

type DownloadState =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "ready"; readonly fileUrl: string }
  | { readonly kind: "failed"; readonly reason: string };

export function BookCardView({ book }: { readonly book: BookCard }) {
  const [download, setDownload] = useState<DownloadState>({ kind: "idle" });

  async function startDownload() {
    if (book.md5 === null) return;
    setDownload({ kind: "working" });
    try {
      const link = await downloadBook({
        data: { md5: book.md5, out: downloadFileName(book) },
      });
      setDownload({ kind: "ready", fileUrl: link.fileUrl });
    } catch (error) {
      setDownload({ kind: "failed", reason: String(error) });
    }
  }

  return (
    <li className="flex flex-col gap-1 p-2" data-book-id={book.id}>
      <p>{book.title}</p>
      <p>{book.author}</p>
      <p className="flex flex-wrap gap-2">
        <span>{book.year ?? "year unknown"}</span>
        <span>{book.format ?? "format unknown"}</span>
        <span>{readableSize(book.sizeBytes)}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {download.kind === "ready" ? (
          <a href={download.fileUrl} download>
            Save to this device
          </a>
        ) : (
          <button
            type="button"
            disabled={book.md5 === null || download.kind === "working"}
            onClick={() => void startDownload()}
          >
            {download.kind === "working" ? "Preparing file…" : "Download"}
          </button>
        )}
        {download.kind === "failed" ? <span>{download.reason}</span> : null}
      </div>
    </li>
  );
}
