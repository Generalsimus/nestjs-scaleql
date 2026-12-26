import { Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest } from 'nestjs-scaleql';
import { Book, TranslatedBooksArgs } from './shared.js';

@Resolver(() => Book)
export class KeysResolver {
  // #region sorted
  @BatchQuery(() => [Book], () => TranslatedBooksArgs, {
    // [1, 2] and [2, 1] find the same books, so they get the same key.
    key: ({ ids, language }) => {
      const sortedIds = ids.toSorted((a, b) => a - b);
      return JSON.stringify([sortedIds, language]);
    },
  })
  getBooks(requests: BatchRequest<TranslatedBooksArgs>[]) {
    // Load the books in this language.
    // #hide
    return [];
    // #show
  }
  // #endregion sorted
}
