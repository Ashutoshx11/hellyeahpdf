// Small helpers for counts and lists in UI copy, so labels read "1 page" and "a, b and c".

/** "1 page", "2 pages", "0 pages". Pass the plural when it isn't the singular plus "s" ("1 copy", "3 copies"). */
export function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

/** "a", "a and b", "a, b and c". */
export function listOf(items: readonly string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}
