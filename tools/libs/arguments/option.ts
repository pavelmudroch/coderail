import type { Help } from './help.ts';
import { boolean } from './options/boolean.ts';

type Char =
    | 'a'
    | 'b'
    | 'c'
    | 'd'
    | 'e'
    | 'f'
    | 'g'
    | 'h'
    | 'i'
    | 'j'
    | 'k'
    | 'l'
    | 'm'
    | 'n'
    | 'o'
    | 'p'
    | 'q'
    | 'r'
    | 's'
    | 't'
    | 'u'
    | 'v'
    | 'w'
    | 'x'
    | 'y'
    | 'z';
type Numeric = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type Short = Char | Uppercase<Char> | Numeric;

export type OptionNames = { short: Short; long?: string } | { short?: Short; long: string };
export type Negation<T> = OptionNames & {
    value?: T;
};

export type OptionArgs<T> = Help &
    OptionNames & {
        negation?: Negation<T>;
    };

export type Occurrence = {
    name: string;
    value?: string;
};

export interface Option<T> {
    parse(occurrence: Occurrence, previous?: T): T;
    help(): Help;
}

export const option = { boolean };
