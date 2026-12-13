export function responseNamespace(queryName: string): string {
  return `cache:${queryName}`;
}

export function itemNamespace(queryName: string): string {
  return `items:${queryName}`;
}
