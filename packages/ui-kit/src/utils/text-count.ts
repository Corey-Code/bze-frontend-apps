import {utf8Length} from "./dao/validate";

const n = (value: number): string => value.toLocaleString('en-US');

/** What the counter under a text field says, and whether the text is over its limit. */
export interface TextCount {
    text: string;
    over: boolean;
    /** The UTF-8 bytes used. */
    used: number;
}

/**
 * The counter under a text field the chain limits in UTF-8 bytes: "34 / 140 characters". It counts bytes, as the
 * chain does, but says "characters"; over the limit it says why a short text can be too long.
 */
export const textCount = (text: string, max: number): TextCount => {
    const used = utf8Length(text);
    return used > max
        ? {text: `${n(used)} / ${n(max)} characters. Too long: accents and emoji count as 2–4 characters.`, over: true, used}
        : {text: `${n(used)} / ${n(max)} characters`, over: false, used};
};
