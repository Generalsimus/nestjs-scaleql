import { readFile } from 'node:fs/promises';

/** Undefined when the app is bundled into one file, without our package.json. */
export async function readPackageVersion(): Promise<string | undefined> {
  try {
    const file = new URL('../../package.json', import.meta.url);
    const { name, version } = JSON.parse(await readFile(file, 'utf8'));
    return name === 'nestjs-scaleql' ? version : undefined;
  } catch {
    return undefined;
  }
}
