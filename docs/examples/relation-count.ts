import { Field, Int, ObjectType, Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest, Relation } from 'nestjs-scaleql';
import { AuthorBooksArgs } from './relations.js';
import { Book, db } from './shared.js';

@Resolver(() => Book)
export class BooksResolver {
  // #region count-query
  @BatchQuery(() => [Int], () => AuthorBooksArgs, {
    key: ({ authorIds }) => authorIds.join(),
  })
  async getAuthorBookCounts(requests: BatchRequest<AuthorBooksArgs>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.authorIds));
    const counts = await db.books.countByAuthors([...ids]);

    return requests.map(({ key, args }) => ({
      key,
      // One number for each id.
      data: args.authorIds.map((id) => counts.get(id) ?? 0),
    }));
  }
  // #endregion count-query
}

@ObjectType()
export class Author {
  @Field(() => Int)
  id: number;

  // #region count
  @Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBookCounts', {
    one: true,
    nullable: false,
  })
  bookCount?: number;
  // #endregion count
}
