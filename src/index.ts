import 'reflect-metadata';

export type {
  BatchErrorTtlFunction,
  BatchTtlFunction,
  BatchKeyFunction,
  BatchOptions,
  BatchRequest,
  BatchResponse,
  BatchWeightFunction,
  BatchUser,
} from './batch.types.js';
export type {
  BatchModuleAsyncOptions,
  BatchModuleOptions,
  BatchRedisOptions,
} from './batch-module.options.js';
export { clearCache, clearCacheMany } from './caching/clear-cache.js';
export { BatchModule } from './batch.module.js';
export {
  BatchMutation,
  type BatchMutationOptions,
} from './decorators/batch-mutation.decorator.js';
export {
  BatchQuery,
  type BatchQueryOptions,
} from './decorators/batch-query.decorator.js';
export type { BatchItemCacheOptions } from './decorators/item-cache.options.js';
export {
  Relation,
  type RelationOptions,
} from './decorators/relation.decorator.js';
