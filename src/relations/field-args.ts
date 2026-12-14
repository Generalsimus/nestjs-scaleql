import type { Type } from '@nestjs/common';
import { ArgsType, OmitType } from '@nestjs/graphql';
import { getFieldsAndDecoratorForType } from './nest-internals.js';
import { nameOf, type Relation } from './relation.js';

export interface FieldArgs {
  /** What clients can give the field: the args of the query without `arg`. */
  type?: Type;
  /** Whether `arg` is a list. */
  takesList: boolean;
}

/** Divides the args of a query between the model and the clients. */
export function toFieldArgs(relation: Relation, argsType: Type): FieldArgs {
  const { arg, query } = relation;
  const { fields } = getFieldsAndDecoratorForType(argsType, { decorator: ArgsType });
  const ownArg = fields.find(({ name }) => name === arg);
  if (!ownArg) {
    throw new Error(`${nameOf(relation)}: ${query} has no argument ${arg}`);
  }
  // NestJS finds out about lists when it calls this.
  ownArg.typeFn();
  return {
    type: fields.length > 1 ? OmitType(argsType as Type<Record<string, unknown>>, [arg], ArgsType) : undefined,
    takesList: ownArg.options.isArray === true,
  };
}
