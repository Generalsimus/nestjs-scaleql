// What the samples use but do not show.
import { ArgsType, Field, ID, Int, ObjectType } from '@nestjs/graphql';

export interface User {
  id: number;
  role: 'user' | 'admin';
  companyId: number;
}

@ObjectType()
export class Book {
  @Field(() => Int) id: number;
  @Field() title: string;
  authorId: number;
  isDraft: boolean;
}

@ObjectType()
export class Order {
  @Field(() => ID) id: string;
  @Field() product: string;
  /** Null when a guest ordered. */
  userId: number | null;
}

@ObjectType()
export class AuthorStats {
  @Field(() => Int) bookCount: number;
}

@ArgsType()
export class AuthorStatsArgs {
  @Field(() => Int) authorId: number;
}

@ArgsType()
export class BooksArgs {
  @Field(() => [Int]) ids: number[];
}

@ArgsType()
export class SearchBooksArgs {
  @Field({ nullable: true }) text?: string;
}

@ArgsType()
export class TranslatedBooksArgs {
  @Field(() => [Int]) ids: number[];
  @Field({ nullable: true }) language?: string;
}

@ArgsType()
export class OrdersArgs {
  @Field({ nullable: true }) product?: string;
}

@ArgsType()
export class CreateOrderArgs {
  @Field() product: string;
}

@ArgsType()
export class RenameBookArgs {
  @Field(() => Int) id: number;
  @Field() title: string;
}

/** Stands for your database. */
export declare const db: {
  books: {
    findByIds(ids: number[]): Promise<Book[]>;
    rename(id: number, title: string): Promise<Book>;
    findByAuthors(authorIds: number[]): Promise<Book[]>;
    /**
     * How many books each author has, by author id: `GROUP BY author_id`.
     * Authors without books are missing.
     */
    countByAuthors(authorIds: number[]): Promise<Map<number, number>>;
    /**
     * `UPDATE books ... FROM (VALUES ...) RETURNING *`. Returns each renamed book
     * once, and no book for unknown ids. If an id is in the list twice, only the
     * last title is sent to the database.
     */
    renameMany(changes: { id: number; title: string }[]): Promise<Book[]>;
  };
  orders: {
    findByUsers(userIds: number[]): Promise<Order[]>;
    /** `INSERT INTO orders ... VALUES ...` */
    insertMany(orders: Order[]): Promise<void>;
  };
};
