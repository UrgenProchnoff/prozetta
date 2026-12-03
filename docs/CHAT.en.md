# Translating in a chat: the whole book in one model

The usual pipeline works chunk by chunk: the model translates each chunk on its
own, seeing only that chunk and the hints from the glossary. This route is
different. A model with a million-token window (Gemini 4 Neon, Hydrogen) holds
the whole book in one chat: it reads the book first and makes the glossary and
the passport, then translates in batches, each batch with the book translated
so far in view. On Halting State this halved the inconsistencies between
chunks: formal and informal address, recurring terms, references back.

Every command on this route runs from the command line. There are two ways to
get a request to the model:

- **By hand.** The program writes the request to a file. You paste it into a
  web console's chat (Google AI Studio) and save the answer to a file beside
  it. Any model with a large window will do.
- **Through agy.** The `run` command sends the requests itself, through
  Antigravity's command-line agent, and saves the answers. It works on the
  subscription, with no web console. See "Through agy" below.

The two can be mixed: prepare the book by hand and translate through agy. The
one thing that cannot be done is to continue through agy a chat started by
hand, or the other way round.

## The order of work

```bash
node src_v4/tools/prep.js init txt/Book.txt --lang Russian --suffix rus   # 1. project
node src_v4/tools/prep.js build Book [--reference txt/Book1_rus.txt]     # 2. preparation
node src_v4/tools/prep.js run Book                                       #    (or by hand)
node src_v4/tools/prep.js apply Book
node src_v4/tools/reference.js build Book txt/Book1_rus.txt              # 3. reference check (optional)
node src_v4/tools/glossary_prune.js build Book                           # 4. prune (optional)
node src_v4/tools/batch.js run Book --size 8                             # 5. translation
node src_v4/tools/batch.js run Book --fix                                # 6. fixes
node src_v4/main.js --stage=export --file=txt/Book.txt                   # 7. assembly
```

`Book` is the project's name: the book's file name without the extension.

## 1. The project

```bash
node src_v4/tools/prep.js init txt/Book.txt [--lang LANGUAGE] [--suffix CODE] [--tokens N]
```

Cuts the book into chunks and creates the project. No model is called. The
language and the suffix default to the settings. The language is written the
way the model's instructions expect it: "German" with English instructions,
«немецкий» with Russian ones.

`--tokens N` is the chunk size in tokens, 5,000 by default (`batch.chunkTokens`).
A chunk closes near it, at the end of a paragraph; a chapter end closes it
sooner. Chunks are larger on this route than chunk by chunk: the chat itself
holds the context. Too large gets in the way of fixes: a fix turn rewrites the
whole chunk. The size is kept with the project, and the passport's
point-of-view boundaries re-cut the book at the same size. A project cut
earlier can be cut again with `node src_v4/tools/rechunk.js Book --tokens N`,
as long as nothing in it is translated.

## 2. Preparation: glossary and passport

```bash
node src_v4/tools/prep.js build Book [--reference txt/Book1_rus.txt]
node src_v4/tools/prep.js run   Book [--model NAME] [--effort LEVEL]
node src_v4/tools/prep.js apply Book [--only glossary|passport] [--min-chunks N] [--replace]
```

`build` writes three requests into `projects/Book/prep/`, all for **one** chat:

1. `prompt_1.txt` — the instructions, the whole book and, with `--reference`,
   the published translation of the series' previous book. It asks for names:
   characters, places, ships, organisations.
2. `prompt_2.txt` — terms.
3. `prompt_3.txt` — the book's passport.

Every request after the first reads the whole book again from the head of the
chat. `build` prints the size of that head and roughly how many tokens the
three requests will take.

By hand: paste the three files one after another into one chat and save the
answers as `answer_1.txt`, `answer_2.txt`, `answer_3.txt` in the same folder.
Through agy: `run` does the same by itself. If a run breaks off, running it
again asks only for what is missing, in the same conversation.

`apply` writes the glossary straight away, without going through the entries
one at a time: there are hundreds. Before that it checks every entry:

- every form of a word must be found in the text the way the translator's hint
  will find it, as a whole word;
- a word found in only one chunk is dropped with all its forms: the translator
  sees every use of it at once and needs no hint. The threshold is
  `--min-chunks`;
- a form an earlier entry already named is dropped;
- when a translation is taken from the series' previous book, its quote is
  looked for there. Entries whose quote is not found are listed for checking
  by hand.

`apply` says what it dropped and why. The forms of a name become linked entries
("= Full Name"); the forms of a term become entries of their own with the same
translation.

If the project already has a glossary, `apply` refuses without `--replace`.
With it, the old glossary is kept as `glossary.before-prep.json` and its review
is set aside. The passport goes through the same checks as the usual passport
stage. `--only passport` applies the passport alone, `--only glossary` the
glossary alone.

This is the point to open the glossary and the passport in the interface and
look them over. If the passport has several narrators, ask for the
point-of-view boundaries on its page.

## 3. Checking against the series' previous book

For when the previous book of the series has been published in translation. If
that translation was given to the preparation with `--reference`, the series'
names are already taken from it, and this check is optional.

```bash
node src_v4/tools/reference.js build Book txt/Book1_rus.txt [--parts N] [--book] [--separate]
node src_v4/tools/reference.js run   Book [--model NAME] [--effort LEVEL]
node src_v4/tools/reference.js apply Book [--replace]
```

The glossary goes in parts of about 400 entries. With `--book` the first part
also carries this book's original: the model understands the entries better,
at twice the size. With `--separate` every part stands alone, for a chat of its
own.

Only translation and gender are taken from the previous book. Each edit's quote
is looked for in that book, and an edit whose quote is not found is dropped.
The edits that pass become findings in the glossary editor and reach the
glossary only when you accept them.

## 4. Pruning

When the glossary has grown too large, the model proposes what to remove.

```bash
node src_v4/tools/glossary_prune.js build Book [--target 800]
node src_v4/tools/glossary_prune.js run   Book
node src_v4/tools/glossary_prune.js apply Book [--replace]
```

The answer is expected in `prune/answer.txt`. Removals also become findings in
the glossary editor. Entries marked checked are left alone. Forms of one word
are only removed together.

## 5. Translating in batches

Through agy, turn after turn to the end of the book, or N turns:

```bash
node src_v4/tools/batch.js run Book [--size 8] [--turns N] [--model NAME] [--effort LEVEL]
```

Each turn is built and sent, and its answer is saved as `batch/answer_NNN.txt`,
checked and written into the project. Chunks that failed the check go first
into the next turn.

By hand, one turn at a time:

```bash
node src_v4/tools/batch.js next   Book [--size 8] [--from N] [--new-chat] [--file] [--force]
node src_v4/tools/batch.js import Book [--chat-tokens N]
node src_v4/tools/batch.js status Book [--chat-tokens N]
```

`next` writes the turn to `batch/turn_NNN.txt` and says whether to paste it into
the same chat or a new one. Save the answer as `batch/answer_NNN.txt`. If the
answer breaks off, save its continuation as `answer_NNNb.txt`. `import` checks
the answer and writes the accepted chunks.

- `--size` — chunks per turn, 10 by default.
- `--from N` — start at chunk N.
- `--file` asks the model to write its answer to a file with code execution.
  `import` takes it from the downloads folder.
- `--force` rebuilds a turn that has no answer yet.
- `--chat-tokens N` — the chat's size as the console shows it. The model's
  reasoning stays in the chat, but the program cannot see it. This figure lets
  a new chat open before the old one overflows. Through agy the size is known
  without it.

### A new chat, and the summary of decisions

When a chat nears its limit (`batch.epochTokens` in the settings, 850,000 by
the program's count, about 980,000 by Gemini's), the
next turn opens a new chat. Its head holds the book translated so far, as much
as fits in `batch.seedTokens`.

Whatever the old chat settled on its own — names and words outside the hints,
who addresses whom how, the characters' voices — the new chat does not see. So
before the switch the old chat is asked to sum up its decisions, and the new
chat opens with that summary at its head.

- Through agy this happens by itself. `--no-summary` opens the new chat without
  a summary.
- By hand: when the chat reaches about 850,000 by the console's count, run `batch.js summary Book`,
  paste `batch/summary_prompt_N.txt` into the **same** chat and save the answer
  as `batch/summary_N.txt`. The next `next` opens the new chat with the summary.

`--new-chat` opens a new chat whatever the size.

## 6. Fixes

After the translation review (on the monitor, or
`node src_v4/main.js --stage=review`) the accepted findings wait on their
chunks. A fix turn sends those chunks back to the chat with the advice and the
current translation:

```bash
node src_v4/tools/batch.js run Book --fix        # through agy
node src_v4/tools/batch.js fix Book              # by hand, then import
```

## 7. Assembly

```bash
node src_v4/main.js --stage=export --file=txt/Book.txt
```

The command assembles the text. The FB2 is assembled on the Book page in the
interface, as after the usual translation.

## Through agy

agy is Antigravity's command-line agent. Version 1.5 or later is needed:
`agy --version`. Sign in to it once, interactively. `agy -p "/quota"` shows the
quota, `agy models` the models.

> Google does not support wrapping agy in other programs on consumer plans.
> Use this at your own risk.

How `run` works:

- agy runs in an empty folder of its own in the system's temporary directory.
  It sees no project files.
- agy silently cuts a message longer than about 190 KB: the model gets the
  head and a `<truncated N bytes>` mark, and the turn still counts as a
  success. So a message longer than 150 KB (`agy.inlineBytes`) is put into
  files in that folder, 40 KB and at most 700 lines each (`agy.partBytes`,
  `agy.partLines`), and the model is asked to read them in order — the one
  thing it is expected to do with its tools. After the turn the program checks
  that every file was read; if one was not, the answer is not taken. A whole
  book for the preparation is read this way in a few dozen calls.
- Each chat is one agy conversation. The conversation is recorded in the
  project: `prep/chat.json`, `reference/chat.json`, `prune/chat.json`, and
  `batch.json` for the translation. The next turn continues the same
  conversation, and earlier turns are read from the cache.
- An answer is saved as soon as its turn ends. A turn that ends in an error
  stops the work; running again picks up from what is missing.
- An answer left over from an earlier build stops `run`: it would otherwise be
  taken for an answer to the new request. Move it aside, or build the request
  again.
- agy compacts a conversation when it fills, and the chat would then hold a
  summary of the book instead of the book. So the compaction threshold is
  raised to 950,000 (`agy.compactAt`).

agy can also be the large model's provider: in the settings, on the large
model's card, the provider "agy". The passport, the glossary review and the
translation review then go through the subscription as well, the model named
there from `agy models`. Such a request may be up to 800,000 tokens
(`agy.bookTokenBudget`) rather than a free API's per-minute quota; for Claude
and GPT models 500,000 (`agy.bookTokenBudgetClaude`), as they count the same
text as about 1.7 times the tokens the program does, and Gemini as about 1.15. They also spend the quota far
faster: one book of about 1 MB took a third of Claude's weekly quota. Gemini
suits translating in a chat better.

The default model is `gemini-4-neon-high`; the suffix is the reasoning level.
`--model` or the `agy.model` setting picks another. The agent's own prompt adds
about 10,000 tokens to every turn.

## The project's files

| File | What it holds |
|---|---|
| `prep/prompt_N.txt`, `answer_N.txt` | the preparation's requests and answers |
| `reference/…`, `prune/…` | the same for the reference check and pruning |
| `*/build.json` | when and from what the request was built; tells old answers apart |
| `*/chat.json` | the agy conversation and the tokens spent per turn |
| `batch/turn_NNN.txt`, `answer_NNN.txt` | translation turns and answers |
| `batch/summary_N.txt` | chat N's summary of decisions |
| `batch.json` | the batch state: the chat, the turns, what to ask for again, the agy conversations |

## Settings

In `src_v4/config.js`:

- `batch.size` — chunks per turn (10).
- `batch.chunkTokens` — the chunk size at `init` (5,000).
- `batch.epochTokens` — when to open a new chat (850,000).
- `batch.seedTokens` — how much of the translated book goes into a new chat's
  head (300,000).
- `batch.thinkingPerTurn` — how much reasoning per turn to assume until the
  chat's size is measured (50,000).
- `batch.answerToFile` — the same as `--file`, for every turn.
- `agy.inlineBytes`, `agy.partBytes`, `agy.partLines` — from what size a message
  goes as files, and how large the files are.
- `agy.bin`, `agy.model`, `agy.compactAt` — the agy command, the default model,
  the conversation's compaction threshold.
