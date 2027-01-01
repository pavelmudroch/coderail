import type { Never } from '@cr/types';
import type { Option, OptionArgs } from '../option.ts';

type Choices = readonly [string, ...string[]];

type StringValidation = {
    minLength?: number;
    maxLength?: number;
    pattern?: RegExp;
};

type StringConstraints = StringValidation & {
    choices?: never;
};

type StringChoiceConstraints<T extends Choices> = Never<StringValidation> & {
    choices: T;
};

type StringValArgs = OptionArgs<string> &
    StringConstraints & {
        default?: string | undefined;
        append?: false;
    };

type StringAppendArgs = OptionArgs<readonly string[]> &
    StringConstraints & {
        default?: readonly string[];
        append: true;
    };

type StringChoiceValArgs<T extends Choices> = OptionArgs<T[number]> &
    StringChoiceConstraints<T> & {
        default?: T[number] | undefined;
        append?: false;
    };

type StringChoiceAppendArgs<T extends Choices> = OptionArgs<readonly T[number][]> &
    StringChoiceConstraints<T> & {
        default?: readonly T[number][];
        append: true;
    };

export type StringArgs =
    | StringValArgs
    | StringAppendArgs
    | StringChoiceValArgs<Choices>
    | StringChoiceAppendArgs<Choices>;

type ValidateChoices<T extends StringArgs> = T extends { choices: infer U extends Choices }
    ? T extends { append: true }
        ? StringChoiceAppendArgs<U>
        : StringChoiceValArgs<U>
    : unknown;

type StringValue<T extends StringArgs> = T extends { choices: infer U extends Choices }
    ? U[number]
    : string;

export type StringOption<T extends StringArgs> = T extends { append: true }
    ? Option<StringValue<T>[]>
    : T extends { default: string }
      ? Option<StringValue<T>>
      : Option<StringValue<T> | undefined>;

export function string<const T extends StringArgs>(
    args: T & ValidateChoices<NoInfer<T>>,
): StringOption<T> {
    return {} as StringOption<T>;
}
