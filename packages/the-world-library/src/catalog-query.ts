type CatalogQueryRequest = {
  readonly language?: string | undefined;
  readonly extension?: string | undefined;
  readonly contentType?: string | undefined;
  readonly yearFrom?: number | undefined;
  readonly yearTo?: number | undefined;
};

function normalizeLanguage(raw: string): string {
  const trimmed = raw.trim();
  const dash = trimmed.indexOf("-");
  if (dash < 0) return trimmed.toLowerCase();
  return `${trimmed.slice(0, dash).toLowerCase()}${trimmed.slice(dash)}`;
}

export function queryTerms(request: CatalogQueryRequest): object[] {
  const filters: object[] = [];
  const language =
    request.language === undefined ? "" : normalizeLanguage(request.language);
  if (language) {
    filters.push({
      term: { "search_only_fields.search_most_likely_language_code": language },
    });
  }
  const extensions = (request.extension ?? "")
    .split(",")
    .map((extension) => extension.trim().toLowerCase())
    .filter((extension) => extension.length > 0);
  if (extensions.length === 1) {
    filters.push({
      term: { "search_only_fields.search_extension": extensions[0] },
    });
  }
  if (extensions.length > 1) {
    filters.push({
      terms: { "search_only_fields.search_extension": extensions },
    });
  }
  const contentType = request.contentType?.trim().toLowerCase();
  if (contentType) {
    filters.push({
      term: { "search_only_fields.search_content_type": contentType },
    });
  }
  if (request.yearFrom !== undefined || request.yearTo !== undefined) {
    const range: Record<string, string> = {};
    if (request.yearFrom !== undefined) range.gte = String(request.yearFrom);
    if (request.yearTo !== undefined) range.lte = String(request.yearTo);
    filters.push({ range: { "search_only_fields.search_year": range } });
  }
  return filters;
}
