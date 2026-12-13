import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { BatchModule } from 'nestjs-scaleql';
import { BooksResolver } from './books.resolver.js';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
    }),
    BatchModule.forRoot({
      redis: { url: 'redis://localhost:6379' },
      user: () => null, // No login yet, so everything is public.
    }),
  ],
  providers: [BooksResolver],
})
export class AppModule {}
