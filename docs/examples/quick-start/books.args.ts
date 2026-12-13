import { ArgsType, Field, Int } from '@nestjs/graphql';

@ArgsType()
export class BooksArgs {
  @Field(() => [Int])
  ids: number[];
}
