import { createEnrichment } from "../../src/book-enrichment.server";
import { testFolder } from "./test-folder";

export const first = "04cefa6a0000000000000000000000aa";
export const day = 24 * 60 * 60 * 1000;
export const startsAt = 1_000_000_000;

type World = {
  readonly records: Readonly<Record<string, unknown>>;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly folder?: string;
};

type Settings = Parameters<typeof createEnrichment>[0];

type EnrichmentWorld = {
  readonly folder: string;
  readonly asked: readonly string[];
  readonly looked: readonly string[];
  readonly waited: readonly number[];
  readonly settings: Settings;
  readonly written: Promise<void>;
  readonly enrich: ReturnType<typeof createEnrichment>;
};

export async function worldOf(world: World): Promise<EnrichmentWorld> {
  const folder = world.folder ?? testFolder("books-web-enrichment-");
  const asked: string[] = [];
  const looked: string[] = [];
  const waited: number[] = [];
  let wrote: () => void = () => undefined;
  const written = new Promise<void>((resolve) => {
    wrote = resolve;
  });
  let clock = startsAt;
  const settings = {
    folder,
    record: (md5: string) => {
      looked.push(md5);
      return Promise.resolve(world.records[md5]);
    },
    fetch: (url: string) => {
      asked.push(url.replace("https://openlibrary.org", ""));
      const answer = world.answers[url.replace("https://openlibrary.org", "")];
      return Promise.resolve(
        answer === undefined
          ? new Response("missing", { status: 404 })
          : Response.json(answer),
      );
    },
    now: () => clock,
    wait: (milliseconds: number) => {
      waited.push(milliseconds);
      clock += milliseconds;
      return Promise.resolve();
    },
    write: async (path: string, text: string) => {
      await Bun.write(path, text);
      wrote();
    },
  };
  return {
    folder,
    asked,
    looked,
    waited,
    settings,
    written,
    enrich: createEnrichment(settings),
  };
}

export const reeves = {
  record: {
    description:
      "&quot;A landmark&quot; &mdash; David Brooks<br>Real, <b>practical</b> solutions for boys and men who are struggling.",
    identifiers: { open_library: ["OL38470624M", "OL28107349W"] },
  },
};

export const wellRated = { summary: { average: 4.2256, count: 1108 } };
