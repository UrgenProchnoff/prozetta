import { fromPreTrained } from "@lenml/tokenizer-gemma3";
import config from '../config.js';
import { isHeading } from './book_assembler.js';

/**
 * The chunk size a project was cut at, or the settings' size for a project that
 * never recorded one. A book prepared in one chat is cut far larger than one
 * translated chunk by chunk, and every later re-cut (the point-of-view map,
 * tools/rechunk.js) has to keep the size the project was made with rather than
 * fall back to whatever the settings say today.
 *
 * @param {object} [metadata] the project's state.metadata
 * @returns {{base: number, overflow: number}}
 */
export function chunkSizeOf(metadata) {
    const own = metadata?.chunkSize;
    if (own && Number(own.base) > 0 && Number(own.overflow) > 0) {
        return { base: Number(own.base), overflow: Number(own.overflow) };
    }
    return { base: Number(config.pipeline.chunkBaseTokens), overflow: Number(config.pipeline.chunkOverflowTokens) };
}

/**
 * The base and overflow for chunks of about `tokens` each. A chunk takes the
 * base and then most of the overflow before it finds a paragraph end to close
 * on — measured, the median lands near base + 0.85 × overflow — so these put
 * the median at about `tokens`, with chapter ends and the paragraph search
 * scattering the rest from about 0.6 to 1.3 of it.
 */
export function chunkSizeFor(tokens) {
    const n = Math.max(200, Math.round(Number(tokens) || 0));
    return { base: Math.round(n * 0.6), overflow: Math.round(n * 0.5) };
}

/**
 * The size a book is cut at in a mode. A chat holds the context itself and
 * takes chunks of config.batch.chunkTokens; chunk by chunk each one is a call
 * of its own, at the pipeline's size.
 */
export function modeChunkSize(mode) {
    return mode === 'chunks' ? chunkSizeOf() : chunkSizeFor(config.batch.chunkTokens);
}

/**
 * Splits a text on the tokenizer's added tokens, keeping them: what the
 * library does with one regular expression of all 6,415, the longest first.
 * V8 ran that one unevenly, compiling it anew over and over: cutting 10 KB of
 * short lines took 10.8 s. Every added token opens with one of a few
 * characters, so only the places where one stands need a look.
 *
 * It goes where the library keeps its expression: `text.split(x)` asks x for
 * Symbol.split, whatever x is.
 *
 * @param {string[]} contents
 * @returns {{[Symbol.split]: (text: string) => string[]}}
 */
export function addedTokenSplitter(contents) {
    const byFirst = new Map();   // first character -> { lengths, longest first; tokens }
    for (const c of contents) {
        if (!c) continue;
        const group = byFirst.get(c[0]) || { lengths: new Set(), tokens: new Set() };
        group.lengths.add(c.length);
        group.tokens.add(c);
        byFirst.set(c[0], group);
    }
    for (const group of byFirst.values()) group.lengths = [...group.lengths].sort((a, b) => b - a);
    return {
        [Symbol.split](text) {
            const parts = [];
            let from = 0;
            for (let i = 0; i < text.length;) {
                const group = byFirst.get(text[i]);
                const length = group?.lengths.find(n => group.tokens.has(text.slice(i, i + n)));
                if (!length) { i++; continue; }
                if (i > from) parts.push(text.slice(from, i));
                parts.push(text.slice(i, i + length));
                i += length;
                from = i;
            }
            if (from < text.length) parts.push(text.slice(from));
            return parts;
        },
    };
}

let tokenizer = null;

function initTokenizer() {
    if (!tokenizer) {
        tokenizer = fromPreTrained();
        // Only where the splitter is exact: no token that takes spaces with it.
        if (tokenizer.added_tokens_regex && !tokenizer.added_tokens.some(x => x.lstrip || x.rstrip)) {
            tokenizer.added_tokens_regex = addedTokenSplitter(tokenizer.added_tokens.map(x => x.content));
        }
    }
    return tokenizer;
}

/**
 * Tokens in the text a set of chunks holds.
 *
 * The splitter records `tokens` on every chunk and the translation loop records
 * `translationTokens`, and where those survive this is exact and free. Free
 * matters: tokenising Morphotrophic's translation in one go takes 9.4 seconds,
 * and "will this call fit?" is a question asked on a click.
 *
 * Where they do not survive — a project reset used to drop them — the text is
 * counted properly rather than divided by four. Measured on the same book,
 * chars/4 reads 169,704 against a true 156,097, and an estimate 8.6% high is the
 * difference between a size guard that fires when it should and one that refuses
 * a call the provider would have accepted.
 */
export function chunkTokens(chunks, field = 'original') {
    const list = chunks || [];
    const stored = field === 'original' ? 'tokens' : 'translationTokens';
    const relevant = field === 'original' ? list : list.filter(c => c?.translation);
    if (relevant.length && relevant.every(c => c?.[stored])) {
        return relevant.reduce((n, c) => n + c[stored], 0);
    }
    return countTokens(relevant.map(c => c?.[field] || '').join('\n'));
}

export function countTokens(text) {
    try {
        const t = initTokenizer();
        let encoded = t.encode(text);
        return encoded.length;
    } catch (error) {
        // Fallback: 1 word ~ 1.3 tokens. 
        // A rough estimate is better than a crash in production loop.
        const estimate = Math.ceil(text.length / 3);
        console.warn(`[Tokenizer] Error counting tokens, using estimate: ${estimate}. Error: ${error.message}`);
        return estimate;
    }
}


/**
 * Splits text into processable chunks optimizing for sentence/paragraph boundaries
 * @param {string} text 
 * @returns {Array<{original: string, tokens: number}>}
 */
// Minimum size of the text a heading opens for that heading to count as a real
// chapter break. Without it every `NAME:` line in an SMS exchange ("ELAINE: WTF?")
// would start its own chunk and shred the scene into fragments.
const MIN_SECTION_CHARS = 800;

/**
 * Line numbers where a new chapter starts. A chunk must never span one: with a
 * chapter break inside, a single chunk carries two different scenes — and in
 * multi-POV books, two different narrators — into one translation request.
 */
// Chapters titled by their point-of-view character: "SUE: Grand Theft Automatic".
// isHeading() rejects these (the title part has lowercase letters), yet they are
// the real chapter breaks in multi-POV novels. The same shape also labels lines
// in a chat transcript ("ELAINE: WTF?") — MIN_SECTION_CHARS is what separates
// the two, so this pattern is deliberately loose.
const SPEAKER_HEADING = /^\p{Lu}[\p{Lu}\s.'-]{1,30}:\s*\S/u;

function findChapterBreaks(lines) {
    const candidates = [];
    lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (isHeading(trimmed) || SPEAKER_HEADING.test(trimmed)) candidates.push(i);
    });

    const breaks = new Set();
    candidates.forEach((idx, k) => {
        const nextIdx = candidates[k + 1] ?? lines.length;
        const sectionChars = lines.slice(idx, nextIdx).join('\n').length;
        if (sectionChars >= MIN_SECTION_CHARS) breaks.add(idx);
    });
    return breaks;
}

/**
 * Turn character offsets into the line numbers that open a new chunk.
 *
 * The point-of-view boundaries a model reports are positions in the text, while
 * the splitter works in lines. A boundary landing inside a line starts the chunk
 * at that line: a break cannot be finer than the paragraph anyway.
 */
function linesForOffsets(lines, offsets) {
    const breaks = new Set();
    if (!offsets?.length) return breaks;

    const sorted = [...offsets].filter(o => Number.isFinite(o) && o > 0).sort((a, b) => a - b);
    let lineStart = 0, next = 0;
    for (let i = 0; i < lines.length && next < sorted.length; i++) {
        const lineEnd = lineStart + lines[i].length + 1;   // +1 for the '\n'
        while (next < sorted.length && sorted[next] < lineEnd) {
            breaks.add(i);
            next++;
        }
        lineStart = lineEnd;
    }
    return breaks;
}

/**
 * Take out runs of invisible characters — zero-width spaces and joiners, word
 * joiners, invisible operators — and a byte-order mark.
 *
 * A shop's watermark: an ebookpoint book carries 70 runs of 438 of them, each
 * in the middle of a word, presumably the buyer's identity. The tokenizer counts
 * them, so the chunks around a run were cut a third of their size or less, and
 * every prompt carried the mark and the broken word to the model. A lone joiner
 * is left alone: Persian, the Indic scripts and emoji use one between letters.
 */
export function stripInvisibleRuns(text) {
    return String(text).replace(/^﻿/, '').replace(/[​-‍⁠-⁤﻿]{2,}/g, '');
}

/**
 * @param {string} text
 * @param {number[]} [extraBreakOffsets] character offsets that must open a new
 *   chunk — used to re-split a book once a model has reported where its point of
 *   view changes. Without them a heading-less multi-POV book gets boundaries
 *   buried mid-chunk (measured: 28 of 36), and each such chunk carries two
 *   narrators into one translation request.
 */
export function splitTextIntoChunks(text, extraBreakOffsets = [], size = chunkSizeOf()) {
    const TOKENS_LIMIT_1 = size.base;
    const TOKENS_LIMIT_2 = size.overflow;
    console.log('[Tokenizer] Splitting text into chunks...');

    // Normalize line endings
    const cleanText = text.replace(/\r\n/g, '\n');
    const lines = cleanText.split('\n');
    const chapterBreaks = findChapterBreaks(lines);
    for (const line of linesForOffsets(lines, extraBreakOffsets)) chapterBreaks.add(line);
    if (chapterBreaks.size) {
        console.log(`[Tokenizer] Found ${chapterBreaks.size} break(s) — chunks will not span them` +
            `${extraBreakOffsets?.length ? ` (${extraBreakOffsets.length} supplied by the point-of-view map)` : ''}.`);
    }

    let chunks = [];
    let base_fragment = '';
    let raw_additional_fragment = '';

    // A chapter's last few paragraphs are usually too short to stand alone. They
    // belong to the same chapter as the chunk before them (chunks never span a
    // break), so append rather than emit a stub.
    const MIN_TAIL_TOKENS = 300;
    // Ceiling for the merge. In a book of many short sections the tails would
    // otherwise pile onto the same chunk and blow it up several times over.
    const MAX_MERGED_TOKENS = TOKENS_LIMIT_1 + TOKENS_LIMIT_2 + MIN_TAIL_TOKENS;

    // Running counts, a line at a time. Counting the whole fragment again on
    // every line made the split quadratic in the chunk size: unnoticed at 1,000
    // tokens a chunk, over a minute for a 400 KB book at 5,000. A sum of the
    // lines' counts can differ from the count of their concatenation by a token
    // where two lines meet, which moves a threshold by as much — nothing.
    let base_tokens = 0;
    let additional_tokens = 0;

    const flush = () => {
        const pending = base_fragment + raw_additional_fragment;
        base_fragment = '';
        raw_additional_fragment = '';
        base_tokens = 0;
        additional_tokens = 0;
        if (!pending.trim()) return;

        const tokens = countTokens(pending);
        const prev = chunks[chunks.length - 1];
        if (prev && tokens < MIN_TAIL_TOKENS && prev.tokens + tokens <= MAX_MERGED_TOKENS) {
            prev.original += pending;
            prev.tokens = countTokens(prev.original);
            return;
        }
        chunks.push({ original: pending, tokens });
    };

    // Simple accumulator logic
    for (let i = 0; i < lines.length; i++) {
        // Splitting on '\n' leaves a final empty element for a text that ends
        // with one, and appending a newline to that element invented a character
        // the book never had: the reassembled text came out one byte longer than
        // the source. Carrying extraction across a re-split maps terms by offset,
        // and an axis that does not reconstruct is not an axis.
        let line = lines[i] + (i < lines.length - 1 ? '\n' : '');

        // A chapter starts here: close whatever has accumulated so the heading
        // opens a fresh chunk instead of being buried mid-chunk.
        if (chapterBreaks.has(i)) flush();

        // If base is empty or small, add to base
        if (base_tokens < TOKENS_LIMIT_1) {
            base_fragment += line;
            base_tokens += countTokens(line);
        } else {
            // Base is full, start adding to additional
            raw_additional_fragment += line;
            additional_tokens += countTokens(line);

            // Check if additional is full
            if (additional_tokens >= TOKENS_LIMIT_2) {
                // Split the additional fragment smartly
                const split = splitFragment(raw_additional_fragment);

                // Form the chunk
                const chunkText = base_fragment + split.base_fragment;

                chunks.push({
                    original: chunkText,
                    tokens: countTokens(chunkText)
                });

                // Reset for next iteration
                base_fragment = split.additional_fragment;
                base_tokens = countTokens(base_fragment);
                raw_additional_fragment = '';
                additional_tokens = 0;
            }
        }
    }

    // Add remaining text
    flush();

    console.log(`[Tokenizer] Created ${chunks.length} chunks.`);
    return chunks;
}

// Smart splitting
function splitFragment(fragment) {
    let split_fragment = {
        base_fragment: '',
        additional_fragment: '',
    }
    // Every line is written back with a '\n' appended below. The fragment
    // already ends with one, so splitting leaves a trailing empty element that
    // would earn a second newline — one extra blank line per split, drifting the
    // text a character further from the source with every chunk emitted.
    const lines = fragment.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    let bestBreakIndex = -1;

    // Search for: Empty line > Paragraph start > End of sentence

    // 1. Empty lines
    for (let i = lines.length - 2; i >= 0; i--) {
        if (lines[i].trim() === '') {
            bestBreakIndex = i;
            break;
        }
    }

    // 2. If no empty lines, look for paragraph starts (indentation)
    if (bestBreakIndex === -1) {
        for (let i = lines.length - 1; i >= 1; i--) {
            if (lines[i].startsWith('  ') || lines[i].startsWith('\t')) {
                bestBreakIndex = i - 1;
                break;
            }
        }
    }

    // 3. Fallback: just split at the end (or find a period)
    if (bestBreakIndex === -1) {
        bestBreakIndex = lines.length - 1;
    }

    // Construct return object
    for (let i = 0; i < lines.length; i++) {
        if (i <= bestBreakIndex) {
            split_fragment.base_fragment += lines[i] + '\n';
        } else {
            split_fragment.additional_fragment += lines[i] + '\n';
        }
    }

    return split_fragment;
}
