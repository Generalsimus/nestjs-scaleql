import { Logger } from '@nestjs/common';
import { Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest } from 'nestjs-scaleql';
import { Book } from './book.model.js';
import { BooksArgs } from './books.args.js';

const books: Book[] = [
  { id: 1, title: 'Dune' },
  { id: 2, title: 'Neuromancer' },
];

@Resolver(() => Book)
export class BooksResolver {
  private readonly logger = new Logger(BooksResolver.name);

  @BatchQuery(() => [Book], () => BooksArgs, {
    // The default is 20. More time makes the demo easy to see.
    maxWaitMs: 50,
  })
  getBooks(requests: BatchRequest<BooksArgs>[]) {
    this.logger.log(`Received ${requests.length} request(s)`);

    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.ids.includes(book.id)),
    }));
  }
}
