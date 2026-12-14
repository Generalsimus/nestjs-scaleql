import { ArgsType, Field, Int, ObjectType, Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest, Relation } from 'nestjs-scaleql';
import { Book, db } from './shared.js';

// #region query
@ArgsType()
export class AuthorBooksArgs {
  @Field(() => [Int])
  authorIds: number[];
}

@Resolver(() => Book)
export class BooksResolver {
  @BatchQuery(() => [Book], () => AuthorBooksArgs, {
    key: ({ authorIds }) => authorIds.join(),
  })
  async getAuthorBooks(requests: BatchRequest<AuthorBooksArgs>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.authorIds));
    const books = await db.books.findByAuthors([...ids]);

    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.authorIds.includes(book.authorId)),
    }));
  }
}
// #endregion query

// #region model
@ObjectType()
export class Author {
  @Field(() => Int)
  id: number;

  @Field()
  name: string;

  // Calls getAuthorBooks with authorIds = [id].
  @Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBooks')
  books?: Book[];
}
// #endregion model
