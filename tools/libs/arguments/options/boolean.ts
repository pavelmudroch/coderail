import type { Option, OptionArgs } from '../option.ts';

type BooleanCount = OptionArgs<number> & {
    count: true;
    default?: number;
};
type BooleanFlag = OptionArgs<boolean> & {
    count?: false;
    default?: boolean;
};
type BooleanTriState = OptionArgs<boolean | undefined> & {
    count?: false;
    default?: boolean | undefined;
};
export type BooleanArgs = BooleanCount | BooleanFlag | BooleanTriState;

export type BooleanOption<T extends BooleanArgs> = T extends BooleanCount
    ? Option<number>
    : T extends BooleanFlag
      ? Option<boolean>
      : T extends BooleanTriState
        ? Option<boolean | undefined>
        : never;

export function boolean<const T extends BooleanArgs>(args: T): BooleanOption<T> {
    return {} as BooleanOption<T>;
}
