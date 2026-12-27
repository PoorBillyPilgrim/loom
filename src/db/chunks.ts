/** Rows split to fit D1's 100 bound values per statement, e.g. 11 lookups of 9 columns each */
export function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}
