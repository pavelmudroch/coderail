import type { Never } from '@cr/types';
import type { Option, OptionArgs } from '../option.ts';

type Minimum = { min?: number; exclusiveMin?: never } | { min?: never; exclusiveMin?: number };
type Maximum = { max?: number; exclusiveMax?: never } | { max?: never; exclusiveMax?: number };
type Choices = readonly [number, ...number[]];

type NumberConstraints = Minimum &
    Maximum & {
        integer?: boolean;
        choices?: never;
    };

type NumberChoiceConstraints<T extends Choices> = Never<Minimum> &
    Never<Maximum> & {
        integer?: never;
        choices: T;
    };

type NumberValArgs = OptionArgs<number> &
    NumberConstraints & {
        default?: number | undefined;
        append?: false;
    };

type NumberAppendArgs = OptionArgs<readonly number[]> &
    NumberConstraints & {
        default?: readonly number[];
        append: true;
    };

type NumberChoiceValArgs<T extends Choices> = OptionArgs<T[number]> &
    NumberChoiceConstraints<T> & {
        default?: T[number] | undefined;
        append?: false;
    };

type NumberChoiceAppendArgs<T extends Choices> = OptionArgs<readonly T[number][]> &
    NumberChoiceConstraints<T> & {
        default?: readonly T[number][];
        append: true;
    };

export type NumberArgs =
    | NumberValArgs
    | NumberAppendArgs
    | NumberChoiceValArgs<Choices>
    | NumberChoiceAppendArgs<Choices>;

type ValidateChoices<T extends NumberArgs> = T extends { choices: infer U extends Choices }
    ? T extends { append: true }
        ? NumberChoiceAppendArgs<U>
        : NumberChoiceValArgs<U>
    : unknown;

type NumberValue<T extends NumberArgs> = T extends { choices: infer U extends Choices }
    ? U[number]
    : number;

export type NumberOption<T extends NumberArgs> = T extends { append: true }
    ? Option<NumberValue<T>[]>
    : T extends { default: number }
      ? Option<NumberValue<T>>
      : Option<NumberValue<T> | undefined>;

export function number<const T extends NumberArgs>(
    args: T & ValidateChoices<NoInfer<T>>,
): NumberOption<T> {
    return {} as NumberOption<T>;
}
