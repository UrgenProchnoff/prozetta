# Translating in a chat: the whole book in one model

Chunk-by-chunk translation translates each chunk on its own: the model sees
only that chunk and the hints from the glossary. Translating in a chat works
differently. A model with a million-token window (Gemini 4 Neon, Hydrogen) holds
the whole book in one chat. It reads the book first and makes the glossary and
the passport. Then it translates in batches, each batch with the book
translated so far in view. On Halting State this halved the inconsistencies
between chunks: formal and informal address, recurring terms, references back.

A request can reach the model in two ways:

- **Through agy.** The "Send through agy" button sends the requests itself,
  through Antigravity's command-line agent, and saves the answers. It works on
  the subscription, with no API key. See "Through agy" below.
- **By hand.** The program builds the request. You copy it into a web
  console's chat (Google AI Studio) and paste the answer back into the program.
  Any model with a large window will do.

The two can be mixed: prepare the book by hand and translate through agy. The
one thing that cannot be done is to continue through agy a chat started by
hand, or the other way round.

## Turning it on

At the top of the monitor is a switch: **"In a chat" / "Chunk by chunk"**. A new
book opens in a chat. The mode belongs to the book and can be switched at any
time: both write into the same chunks, glossary and passport. You can, for
instance, prepare the glossary and the passport in a chat and translate chunk by
chunk.

With neither agy nor a million-token web console, only a free Google key,
switch the book to "Chunk by chunk": that route is described in the monitor's
help.

## The steps

In a chat the monitor has steps of its own:

**Project → Preparation → Batch translation → Assess translation → Fixes →
Export**

Between preparation and translation the glossary can be checked against the
series' previous book and thinned out. Those buttons, "Reference check" and
"Pruning", are in the glossary editor (below). The line under the steps
names the next one, and the **"▶ Start"** button does it. Below the steps is the
card of the selected step, with its settings and buttons.

At the top of the card is the agy line: its version, the quota left, and a
**"model"** list — the same agy models as the large model's settings. The one
from the settings is chosen first and marked ★; the quota shown is for the
chosen model's family.

Through agy, Start carries a step all the way: it builds the requests, sends
them and applies the answers. Without agy it builds the requests and opens the
**"By hand"** panel.

### Project

The book is cut into chunks; no model is called. **"Chunk size, tokens"** is
5000 by default. A chunk closes near that size, at the end of a paragraph; the
end of a chapter closes it sooner. Chunks are larger than in chunk-by-chunk
translation because the chat itself holds the context. Too large gets in the
way of fixes, since a fix turn rewrites a chunk whole.

The target language and the file suffix are set in the fields under the steps,
before the project is made. Write the language the way the model's instructions
expect it: "German" with English instructions, «немецкий» with Russian ones.

The size is recorded in the project, and marking the narrators in the passport
re-cuts the book at that same size.

### Preparation: the glossary and the passport

The model reads the whole book and answers three requests in **one** chat:
names (characters, places, ships, organisations), terms, and the book's
passport.

- **"Previous book’s translation"** is the published translation of the
  series' previous book, if there is one. The series' names are then taken from
  it. The list is made of the files in the program's `txt/` folder. The
  **"Upload…"** button beside it puts a `.txt` file from your computer there and
  selects it at once; no project is made from it, and it stays off the front
  page's list of books once a request has been built from it.
- **"At least, chunks"**: a word found in fewer chunks is dropped (2 by
  default). The translator sees every use of it anyway.
- **"replace the current glossary"** appears if the project already has a
  glossary. The old one is kept as `glossary.before-prep.json`.

The buttons are **"Build the requests"**, **"Send through agy"** while answers
are missing, and **"Apply"** once every answer is in.

"Apply" writes the glossary at once, with no entry-by-entry review: there are
hundreds. Before that it checks every entry:

- every form of a word must be found in the text as a whole word, the way the
  translator's hints will find it;
- a word below the "At least, chunks" threshold is dropped with all its forms;
- a form an earlier entry has already named is dropped;
- if the translation came from the previous book, its quote is looked for there.

A report stays under the step: how many entries there are and what was dropped,
with reasons. Entries whose quote could not be found in the previous book need a
check by hand. In the glossary editor the filter **"not confirmed by the earlier
book"** gathers them. An entry marked checked leaves it.

The forms of a name become linked entries ("= Full Name"). The forms of a term
become separate entries with the same translation. The passport goes through the
same checks as the usual passport stage.

After preparation, open the glossary and the passport and look them over. If
the passport has several narrators, ask for the point-of-view boundaries on its
page.

### Reference check against the series' previous book

The **"Reference check"** button on the glossary editor's toolbar. It opens,
under the toolbar, the same card the monitor's steps have: options, "Build the
requests", "Send through agy", the manual panel, "Apply". While the glossary has
unsaved edits the card is unavailable: the requests are built from the saved
file. The reference check and the pruning also work for a book translated chunk
by chunk.

The check is needed when the previous book's translation is published but was
not given to the preparation. The glossary goes in parts of about 400 entries
each.

- **"Previous book’s translation"**: a file from `txt/`, or one uploaded with
  "Upload…".
- **"Parts"**: how many parts to cut the glossary into. Empty lets the program
  decide.
- **"with the original"**: the first part also carries this book's original.
  The model understands the entries better, but the request is twice as large.
- **"separately"**: each part goes into a new chat of its own.
- **"replace earlier findings"**: drop the findings of the previous review.

Only the translation and the gender are taken from the previous book. Every
change's quote is looked for in the previous book, and a change whose quote is
not found is dropped. The rest become findings in the glossary editor. The line
above them begins "Checked against the earlier book’s translation", and a change
reaches the glossary only when you accept it.

### Pruning

The **"Pruning"** button in the glossary editor, with the same kind of card as
the reference check. If the glossary has grown too large, the model proposes
what to delete. **"Keep
entries"** is how many entries should remain, 800 by default. The deletions
become findings in the glossary editor too, and nothing is deleted by itself.
Pruning leaves entries marked "checked" alone. The forms of one word are deleted
only together.

### Batch translation

Each turn sends a batch of chunks. The chat holds everything translated before
it.

- **"Chunks a turn"**: 10 by default.
- **"Turns"**: how many turns to send through agy. Empty means to the end of the
  book.
- **"new chat"**: the next turn opens a new chat, whatever the size of the
  current one.
- **"no summary"**: the new chat opens without the old one's summary of
  decisions (see below).

The line above the buttons shows the chat: **"Chat 2: ~412,000 of 850,000
(measured) · through agy"**. Each turn's answer is checked and written into the
project at once. Chunks that failed the check are listed under "To ask for
again" and go first in the next turn.

**By hand**, in the "Turns by hand" panel:

1. **"Build a turn"**. The label on the turn says where it goes: **"into the
   same chat"** or **"into a NEW chat"**.
2. **"Copy"**, and paste the turn into the model's chat.
3. Paste the whole answer into the field. If the answer broke off midway, ask
   the model to continue and paste both pieces one after the other.
4. In **"Chat in the console, tokens"**, enter the chat size the console shows
   after the answer. The model's reasoning stays in the chat, and the program
   cannot see it. Without this number the program may open a new chat too late.
5. **"Save and import"**.

### Changing chats and the summary of decisions

When a chat nears its limit, the next turn opens a new one. The threshold is
`batch.epochTokens`: 850 thousand by the program's count, about 980 thousand by
Gemini's. The start of the new chat carries the book translated up to that
point, as much as `batch.seedTokens` allows.

Whatever the old chat decided on its own, the new one does not see: names and
words outside the hints, who addresses whom how, the characters' voices. So
before the switch the old chat is asked to sum up its decisions, and the new
chat opens with that summary.

- Through agy this happens by itself.
- By hand: when the chat line says **"the chat is nearly full"**, press **"Ask
  for the summary of decisions"**. Paste the request into the **same** chat and
  the answer into the field under it. The next turn opens a new chat with the
  summary.

If the chat was opened by hand and the next turn goes through agy, the program
asks whether to open a new chat without a summary: agy cannot continue a chat it
did not start. Press "Cancel" to ask for the summary by hand first, in the same
chat.

### Assess translation

The same step as in chunk-by-chunk translation: the model reads the finished
translation whole and finds what is wrong. You accept the findings on the
monitor. If the large model in the settings is agy, the assessment also runs on
the subscription.

### Fixes

Chunks with accepted assessment advice go back into the chat: the advice and the
current translation. The step works like batch translation, except that
"Build a turn" is **"Build a fix turn"** here. A fix turn does not rewrite a
chunk you have edited by hand.

### Export

Assembles the text, as after chunk-by-chunk translation. The FB2 is assembled on
the "Book" page.

## Through agy

agy is Antigravity's command-line agent. Version 1.5 or later is needed: `agy
--version`. Sign in to it once, interactively, in a terminal. If agy is not
found, the card says so, and everything goes by hand.

> Google does not support wrapping agy in third-party programs on consumer
> plans. Use this at your own risk.

The default model is `gemini-4-neon-high`. The large model's settings (see
below) or the card's "model" list change it. The suffix in the name sets the
reasoning level. The agent's harness adds about 10 thousand tokens to each turn.

Gemini is the better choice for translating in a chat. Claude and GPT models
use up the quota much faster: one book of about 1 MB took a third of Claude's
weekly quota. They also count the same text as about 1.7 times as many tokens,
so a chat sized for Gemini will not fit their window. Enter such a model and the
card warns you.

How it works:

- agy runs in an empty folder of its own in the system's temporary directory.
  It does not see the project's files.
- agy silently truncates a message longer than about 190 KB: the model gets the
  beginning and a `<truncated N bytes>` mark, and the turn still counts as a
  success. So a message over 150 KB goes into files in that folder, 40 KB and
  at most 700 lines each, and the model is asked to read them in order. That is
  the only thing it may use tools for. After the turn the program checks that
  every file was read; if not, the answer is not accepted.
- Each chat is one agy conversation. The next turn continues the same
  conversation, and earlier turns are read from the cache.
- An answer is saved as soon as its turn ends. A turn that ends in an error
  stops the work. The next Start carries on from what is missing.
- agy compacts a conversation by itself when it fills up, and the chat would
  then hold a retelling of the book instead of the book. So the compaction
  threshold is raised to 950 thousand.

### agy as the large model

In the settings, on the large model's card, the provider can be **"agy
(Antigravity subscription)"**. The passport, the glossary review and the
translation assessment then run on the subscription too. The card shows the
models agy offers the subscription and the quota left. The model chosen there is
also the default for translating in a chat.

One such request may be up to 800 thousand tokens, rather than a free API's
per-minute quota. For Claude and GPT models it is 500 thousand: they count the
same text as about 1.7 times as many tokens as the program does, and Gemini as
about 1.15 times.

## From the command line

Everything is also available as commands. The interface runs exactly these, and
the log on the right shows which.

```bash
node src_v4/tools/prep.js init txt/Book.txt [--lang LANGUAGE] [--suffix CODE] [--tokens N]
node src_v4/tools/prep.js build Book [--reference txt/Book1_rus.txt]
node src_v4/tools/prep.js run   Book [--model NAME] [--effort LEVEL]
node src_v4/tools/prep.js apply Book [--only glossary|passport] [--min-chunks N] [--replace]

node src_v4/tools/reference.js build Book txt/Book1_rus.txt [--parts N] [--book] [--separate]
node src_v4/tools/reference.js run   Book
node src_v4/tools/reference.js apply Book [--replace]

node src_v4/tools/glossary_prune.js build Book [--target 800]
node src_v4/tools/glossary_prune.js run   Book
node src_v4/tools/glossary_prune.js apply Book [--replace]

node src_v4/tools/batch.js run    Book [--size 10] [--turns N] [--new-chat] [--no-summary] [--model NAME]
node src_v4/tools/batch.js run    Book --fix
node src_v4/tools/batch.js next   Book [--size 10] [--from N] [--new-chat] [--file] [--force]
node src_v4/tools/batch.js fix    Book
node src_v4/tools/batch.js import Book [--chat-tokens N]
node src_v4/tools/batch.js summary Book
node src_v4/tools/batch.js status Book

node src_v4/tools/rechunk.js Book --tokens N
node src_v4/main.js --stage=export --file=txt/Book.txt
```

`Book` is the project's name, the book's file name without the extension. What
the interface does not have:

- `prep.js apply --only glossary|passport` applies only the glossary or only the
  passport;
- `batch.js next --from N` starts at chunk N;
- `batch.js next --file` asks the model to write its answer to a file through
  code execution, and `import` picks it up from the downloads folder;
- `rechunk.js` re-cuts a project in which nothing is translated yet;
- `run --effort` sets the reasoning level apart from the model's name.

Answers saved by hand lie beside the requests: `prep/answer_N.txt`,
`batch/answer_NNN.txt`, the continuation of a broken-off answer as
`answer_NNNb.txt`, a summary as `batch/summary_N.txt`.

## The project's files

| File | What it holds |
|---|---|
| `prep/prompt_N.txt`, `answer_N.txt` | the preparation's requests and their answers |
| `prep/report.json` | the report of applying the preparation |
| `reference/…`, `prune/…` | the same for the reference check and the pruning |
| `*/build.json` | when and from what a request was built; it tells old answers apart |
| `*/chat.json` | the agy conversation and the tokens spent turn by turn |
| `batch/turn_NNN.txt`, `answer_NNN.txt` | translation turns and their answers |
| `batch/summary_N.txt` | chat N's summary of decisions |
| `batch.json` | the batches' state: the chat, the turns, what to send again, agy conversations |

## Settings

In `src_v4/config.js`:

- `defaultMode`: a new book's mode (`chat`).
- `batch.size`: chunks a turn (10).
- `batch.chunkTokens`: the chunk size when the project is made (5000).
- `batch.epochTokens`: when to open a new chat (850,000).
- `batch.seedTokens`: how much of the translated book goes into the start of a
  new chat (300,000).
- `batch.thinkingPerTurn`: how much reasoning a turn is assumed to take while
  the chat's size is not measured (50,000).
- `batch.answerToFile`: the same as `--file`, for every turn.
- `agy.model`: agy's default model; chosen in the settings.
- `agy.bookTokenBudget`, `agy.bookTokenBudgetClaude`: the limit of a large-model
  request through agy (800,000 and 500,000).
- `agy.inlineBytes`, `agy.partBytes`, `agy.partLines`: from what size a message
  goes as files, and how large those files are.
- `agy.bin`, `agy.compactAt`: the agy command and the conversation's compaction
  threshold.
