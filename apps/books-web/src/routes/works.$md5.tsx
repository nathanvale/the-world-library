import { createFileRoute, notFound } from "@tanstack/react-router";
import { isBookMd5 } from "../book-card";
import { BookPageView, EmptyBookView } from "../book-page-view";
import { readBook } from "../book-server";
import { bookWorks } from "../book-work";

export const Route = createFileRoute("/works/$md5")({
  loader: async ({ params }) => {
    const md5 = params.md5.toLowerCase();
    if (!isBookMd5(md5)) throw notFound();
    const page = await readBook({ data: md5 });
    if (page === null) throw notFound();
    return page;
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title:
          loaderData === undefined
            ? "Bestie Books"
            : `${bookWorks([loaderData.book])[0]?.title ?? loaderData.book.title} · Bestie Books`,
      },
    ],
  }),
  component: WorkPage,
  notFoundComponent: EmptyBookView,
});

function WorkPage() {
  const { book, enrichment } = Route.useLoaderData();
  return <BookPageView book={book} enrichment={enrichment} />;
}
