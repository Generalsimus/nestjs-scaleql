import { ArgsType, Field, Int, ObjectType, Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest, Relation } from 'nestjs-scaleql';
import { Book, db } from './shared.js';

// #region args
@ArgsType()
export class AuthorBooksArgs {
  @Field(() => [Int])
  authorIds: number[];

  @Field(() => Int, { defaultValue: 10 })
  limit: number;
}
// #endregion args

@Resolver(() => Book)
export class BooksResolver {
  // #region query
  @BatchQuery(() => [Book], () => AuthorBooksArgs, {
    key: ({ authorIds, limit }) => `${authorIds.join()}:${limit}`,
  })
  // #endregion query
  async getAuthorBooks(requests: BatchRequest<AuthorBooksArgs>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.authorIds));
    const books = await db.books.findByAuthors([...ids]);

    return requests.map(({ key, args }) => ({
      key,
      data: books
        .filter((book) => args.authorIds.includes(book.authorId))
        .slice(0, args.limit),
    }));
  }
}

@ObjectType()
export class Author {
  @Field(() => Int)
  id: number;

  @Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBooks')
  books?: Book[];
}

// #region subclass
@ObjectType()
export class Novelist extends Author {
  @Field({ nullable: true })
  genre?: string;
}
// #endregion subclass
