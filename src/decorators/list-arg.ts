/** Names of the args that are lists. */
export type ListArg<TArgs> = {
  [K in keyof TArgs]-?: NonNullable<TArgs[K]> extends readonly unknown[]
    ? K
    : never;
}[keyof TArgs];
