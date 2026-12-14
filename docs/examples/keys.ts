import { Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest } from 'nestjs-scaleql';
import { Book, TranslatedBooksArgs } from './shared.js';

@Resolver(() => Book)
export class KeysResolver {
  // #region sorted
  @BatchQuery(() => [Book], () => TranslatedBooksArgs, {
    // [1, 2] and [2, 1] find the same books, so they get the same key.
    key: ({ ids, language }) =>
      JSON.stringify([ids.toSorted((a, b) => a - b), language]),
  })
  getBooks(requests: BatchRequest<TranslatedBooksArgs>[]) {
    // ...
    // #endregion sorted
    return requests.map(({ key }) => ({ key, data: [] }));
  }
}
