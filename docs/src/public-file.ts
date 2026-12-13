/** The URL of a file in `public/`, also when the site is in a subfolder. */
export function publicFile(name: string): string {
  return import.meta.env.BASE_URL + name;
}
