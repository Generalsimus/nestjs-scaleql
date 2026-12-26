import { NotFoundException } from '@nestjs/common';
import { Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest } from 'nestjs-scaleql';
import { AuthorStats, AuthorStatsArgs, Book, BooksArgs, db } from './shared.js';

@Resolver(() => Book)
export class BooksResolver {
  // #region one-load
  @BatchQuery(() => [Book], () => BooksArgs)
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // One database call for the whole batch.
    const ids = new Set(requests.flatMap(({ args }) => args.ids));
    const books = await db.books.findByIds([...ids]);

    // One answer for each request.
    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.ids.includes(book.id)),
    }));
  }
  // #endregion one-load
}

@Resolver(() => AuthorStats)
export class AuthorStatsResolver {
  // #region single
  @BatchQuery(() => AuthorStats, () => AuthorStatsArgs)
  async getAuthorStats(requests: BatchRequest<AuthorStatsArgs>[]) {
    const ids = new Set(requests.map(({ args }) => args.authorId));
    const counts = await db.books.countByAuthors([...ids]);

    return requests.map(({ key, args }) => ({
      key,
      data: { bookCount: counts.get(args.authorId) ?? 0 },
    }));
  }
  // #endregion single
}

@Resolver(() => Book)
export class FindOneResolver {
  // #region find-one
  @BatchQuery(() => [Book], () => BooksArgs, {
    findOne: 'getBook',
  })
  getBooks(requests: BatchRequest<BooksArgs>[]) {
    // The method stays the same.
    // #hide
    return [];
    // #show
  }
  // #endregion find-one
}

@Resolver(() => Book)
export class SizeResolver {
  // #region size
  @BatchQuery(() => [Book], () => BooksArgs, {
    // At most 100 ids in one batch.
    weight: ({ ids }) => ids.length,
    maxBatchWeight: 100,
  })
  getBooks(requests: BatchRequest<BooksArgs>[]) {
    // The method stays the same.
    // #hide
    return [];
    // #show
  }
  // #endregion size
}

@Resolver(() => Book)
export class ErrorsResolver {
  // #region errors
  @BatchQuery(() => [Book], () => BooksArgs)
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.ids));
    const books = await db.books.findByIds([...ids]);

    return requests.map(({ key, args }) => {
      const data = books.filter((book) => args.ids.includes(book.id));
      return data.length > 0
        ? { key, data }
        : { key, error: new NotFoundException('No such books') };
    });
  }
  // #endregion errors
}
