import type { GqlTypeReference } from '@nestjs/graphql';

const ITEM_TYPE = 'nestjs-scaleql:item-type';

/** Remembers on the method of a batch query what it returns a list of. */
export function setItemType(
  method: object,
  itemType: () => GqlTypeReference,
): void {
  Reflect.defineMetadata(ITEM_TYPE, itemType, method);
}

/** Returns undefined when the method is not a batch query. */
export function getItemType(
  method: unknown,
): (() => GqlTypeReference) | undefined {
  return typeof method === 'function'
    ? Reflect.getMetadata(ITEM_TYPE, method)
    : undefined;
}
