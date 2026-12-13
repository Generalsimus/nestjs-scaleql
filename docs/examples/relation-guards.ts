import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { GraphQLModule, Int, Field, ObjectType } from '@nestjs/graphql';
import { Relation } from 'nestjs-scaleql';
import { BooksResolver } from './relations.js';
import type { Book } from './shared.js';

// #region module
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: true,
  // Runs your global guards for relations too.
  fieldResolverEnhancers: ['guards'],
});
// #endregion module

@ObjectType()
export class Author {
  @Field(() => Int)
  id: number;

  // #region field
  @Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBooks', {
    nullable: true,
  })
  books?: Book[];
  // #endregion field
}
