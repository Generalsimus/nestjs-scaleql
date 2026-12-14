import { type CanActivate, type ExecutionContext, Inject, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ArgsType, Field, GqlExecutionContext, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { beforeEach, describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest, Relation } from '../src/index.js';
import { startApp } from './support/start-app.js';

const ROLES = Symbol('roles');
const Roles = (...roles: string[]) => SetMetadata(ROLES, roles);
const Public = () => SetMetadata('isPublic', true);

/** A usual global guard: a login for everything that is not public, and roles. */
@Injectable()
class AuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('isPublic', targets)) return true;
    const { req } = GqlExecutionContext.create(context).getContext();
    const user = JSON.parse(req.headers['x-user'] ?? 'null');
    const roles = this.reflector.getAllAndOverride<string[]>(ROLES, targets);
    return user !== null && (!roles || roles.includes(user.role));
  }
}

@Injectable()
class Bans {
  readonly authorIds = [2];
}

let guardCalls: unknown[] = [];
beforeEach(() => {
  guardCalls = [];
});

/** A guard of one query, which needs its arguments and another provider. */
@Injectable()
class BansGuard implements CanActivate {
  constructor(@Inject(Bans) private readonly bans: Bans) {}

  canActivate(context: ExecutionContext): boolean {
    const args = GqlExecutionContext.create(context).getArgs<BooksArgs>();
    guardCalls.push([context.getClass(), { ...args }]);
    return !this.bans.authorIds.includes(args.authorId);
  }
}

@ArgsType()
class BooksArgs {
  @Field(() => Int)
  authorId: number;

  @Field(() => Int, { defaultValue: 2 })
  limit: number;
}

const answer = (requests: BatchRequest<BooksArgs>[]) => requests.map(({ key, args }) => ({ key, data: [args.authorId] }));

@Resolver()
class BooksResolver {
  @Public()
  @BatchQuery(() => [Int], () => BooksArgs)
  publicBooks(requests: BatchRequest<BooksArgs>[]) {
    return answer(requests);
  }

  @BatchQuery(() => [Int], () => BooksArgs)
  books(requests: BatchRequest<BooksArgs>[]) {
    return answer(requests);
  }

  // Below and above @BatchQuery() count the same.
  @BatchQuery(() => [Int], () => BooksArgs)
  @Roles('admin')
  adminBooks(requests: BatchRequest<BooksArgs>[]) {
    return answer(requests);
  }
}

@Roles('admin')
@Resolver()
class AdminBooksResolver {
  @BatchQuery(() => [Int], () => BooksArgs)
  adminClassBooks(requests: BatchRequest<BooksArgs>[]) {
    return answer(requests);
  }
}

@UseGuards(BansGuard)
@Resolver()
class GuardedBooksResolver {
  @BatchQuery(() => [Int], () => BooksArgs)
  guardedBooks(requests: BatchRequest<BooksArgs>[]) {
    return answer(requests);
  }
}

@ObjectType()
class Author {
  @Field(() => Int)
  id: number;

  @Relation(() => BooksResolver, 'authorId', 'id', 'publicBooks')
  publicBooks: number[];

  @Relation(() => BooksResolver, 'authorId', 'id', 'books')
  books: number[];

  @Relation(() => BooksResolver, 'authorId', 'id', 'adminBooks')
  adminBooks: number[];

  @Relation(() => AdminBooksResolver, 'authorId', 'id', 'adminClassBooks')
  adminClassBooks: number[];

  @Relation(() => GuardedBooksResolver, 'authorId', 'id', 'guardedBooks')
  guardedBooks: number[];
}

@Resolver()
class AuthorsResolver {
  @Public()
  @Query(() => Author)
  author() {
    return { id: 1 };
  }

  @Public()
  @Query(() => Author)
  bannedAuthor() {
    return { id: 2 };
  }
}

const FORBIDDEN = 'Forbidden resource';

const providers = [BooksResolver, AdminBooksResolver, GuardedBooksResolver, AuthorsResolver, Bans];

describe('the access rules of a relation', () => {
  it.each([
    ['a guest', undefined, ['publicBooks']],
    ['a user', { id: 1, role: 'user' }, ['publicBooks', 'books']],
    ['an admin', { id: 2, role: 'admin' }, ['publicBooks', 'books', 'adminBooks', 'adminClassBooks']],
  ])('are those of the query for %s', async (_name, user, allowed) => {
    const { ask } = await startApp([...providers, { provide: APP_GUARD, useClass: AuthGuard }], {}, { fieldResolverEnhancers: ['guards'] });
    for (const field of ['publicBooks', 'books', 'adminBooks', 'adminClassBooks']) {
      const isAllowed = allowed.includes(field);
      expect([field, await ask(`{ ${field}(authorId: 1) }`, user)]).toEqual([field, isAllowed ? [1] : FORBIDDEN]);
      expect([field, await ask(`{ author { ${field} } }`, user)]).toEqual([field, isAllowed ? { [field]: [1] } : FORBIDDEN]);
    }
  });

  it('include the guards of the query, which see all its arguments', async () => {
    // Without `fieldResolverEnhancers`.
    const { ask } = await startApp(providers);
    expect(await ask('{ author { guardedBooks(limit: 1) } }')).toEqual({ guardedBooks: [1] });
    expect(await ask('{ bannedAuthor { guardedBooks } }')).toBe(FORBIDDEN);
    expect(guardCalls).toEqual([
      [GuardedBooksResolver, { authorId: 1, limit: 1 }],
      [GuardedBooksResolver, { authorId: 2, limit: 2 }],
    ]);
  });
});
