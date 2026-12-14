import { CLASS_TYPE_METADATA, type GqlTypeReference, type ReturnTypeFunc } from '@nestjs/graphql';

const RETURN_TYPE = 'nestjs-scaleql:return-type';

/** Remembers on the method of a batch query what it returns, for relations. */
export function setReturnType(method: object, returnType: ReturnTypeFunc): void {
  Reflect.defineMetadata(RETURN_TYPE, returnType, method);
}

/** Returns undefined when the method is not a batch query. */
export function getReturnType(method: unknown): ReturnTypeFunc | undefined {
  return typeof method === 'function' ? Reflect.getMetadata(RETURN_TYPE, method) : undefined;
}

/**
 * The type of the items in a list. Throws when the query returns a single
 * element, with the `feature` that can't work then. Called when the schema is
 * built and not earlier, so models can import each other.
 */
export function toItemType(returnType: ReturnTypeFunc, feature: string): GqlTypeReference {
  const type = returnType();
  if (Array.isArray(type)) return type[0];
  throw new Error(`${feature} needs a query that returns a list: write () => [${nameOf(type)}] instead of () => ${nameOf(type)}`);
}

/**
 * Throws when a method returned a list for a single element, or the other way
 * round. GraphQL would only say that a field is missing. A scalar can be a list
 * itself, such as JSON, so GraphQL checks those.
 */
export function checkData(name: string, returnType: ReturnTypeFunc, data: unknown): void {
  if (data === undefined || data === null) return;
  const type = returnType();
  if (Array.isArray(type)) {
    if (Array.isArray(data)) return;
    throw new Error(`${name} returned data that is not a list. For a single element, write () => ${nameOf(type[0])} instead of () => [${nameOf(type[0])}]`);
  }
  if (Array.isArray(data) && isModel(type)) {
    throw new Error(`${name} returned a list. For a list, write () => [${nameOf(type)}] instead of () => ${nameOf(type)}`);
  }
}

function isModel(type: GqlTypeReference): boolean {
  return typeof type === 'function' && Reflect.hasMetadata(CLASS_TYPE_METADATA, type);
}

/** Classes and scalars have a name. */
function nameOf(type: GqlTypeReference): string {
  return (typeof type === 'function' || typeof type === 'object') && 'name' in type ? String(type.name) : String(type);
}
