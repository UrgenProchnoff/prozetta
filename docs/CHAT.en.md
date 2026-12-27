# Translating in a chat: the whole book in one model

Chunk-by-chunk translation translates each chunk on its own: the model sees
only that chunk and the hints from the glossary. Translating in a chat works
differently. A model with a million-token window (Gemini 4 Neon, Hydrogen) holds
the whole book in one chat. It reads the book first and makes the glossary and
the passport. Then it translates in turns of several chunks, each turn with the
book translated so far in view. On Halting State this halved the inconsistencies
between chunks: formal and informal address, recurring terms, references back.

A request reaches the model in one of three ways. They are the tabs in a phase's
card:

- **"By hand".** The program builds the request. You copy it into a web
  console's chat (Google AI Studio) and paste the answer back into the program.
  Any model with a large window will do.
- **"CLI agent".** The program sends the requests itself, through a command-line
  agent, and saves the answers. There are two, agy (Antigravity) and
  claude (Claude Code). Each works on its own subscription, with no API key. See
  "Through agy" and "Through claude" below.
- **"API".** The program sends the requests itself, to the large model's
  provider, with a key. See "By API" below.

The chosen tab is remembered for the book, with the agent or provider and the model.
Until you choose, it is set by **"How to send by default"** on the large model's
card: "CLI agent: agy", "CLI agent: claude" or "API". If the agent picked there
is not found, it is "By hand". Nothing is sent until you press the button; by API it may cost money.

The ways can be mixed: prepare the book by hand and translate through agy. A
chat begun one way cannot always be continued another:

- **by API** any chat can be continued: the program sends it again from the
  saved turns and answers;
- **an agent** continues only chats it has carried from the start. Pick the other
  agent and the old one writes its summary of decisions, with which the other
  opens a new chat; the program asks first;
- **by hand** a chat that went through an agent or by API cannot be continued: no web
  console has it.

When a chat cannot be continued, the program asks whether to open a new one.

## Turning it on

The mode is picked when the project is created, in the monitor's "Project" card.
If the program finds agy, "In a chat" is ticked to begin with. Later the
monitor's status line switches it at any time: both write into the same chunks,
glossary and passport. You can, for instance, prepare the glossary and the
passport in a chat and translate chunk by chunk.

Chunks are larger in a chat. While nothing is translated, switching modes offers
to cut the book again for the new mode.

With only a free Google key, and neither agy nor a million-token web console, it
is simpler to switch the book to "Chunk by chunk": that route is described in the
monitor's help. By API on a free key only a small book can be translated in a
chat ("By API" below says why).

## Phases

The monitor's phases are the same as chunk by chunk:

**Project → Glossary and passport → Translation → Assess translation → Fixes →
Export**

In a chat, "Glossary and passport" is the preparation in one chat, and
"Translation" and "Fixes" go in turns. Between preparation and translation the
glossary can be checked against the series' previous book and thinned out. Those
buttons, "Reference check" and "Clean-up", are in the glossary editor (below).
The "Next: …" line in a phase's card says what to do, and the card's main
button does it.

In the card are the tabs **"By hand"**, **"CLI agent"** and
**"API"**. "CLI agent" has the **"agent"** list, the agent's version, the quota left and a
**"model"** list — the same models as in the settings. claude also has a
**"reasoning"** list, with the levels the chosen model has. agy's quota is for the
chosen model's family. "API" shows the provider and the model. The model and the
provider from the settings are marked ★.

From "CLI agent" and "API", the main button carries a step all the way: it
builds the requests, sends them and applies the answers. From "By hand" it builds
the requests, and they appear in the card; while the program waits for an
answer there is no main button, and the button under the answer field saves it.
To the left of that button are "Take the turn back" and "Build again": the first
puts everything back as it was before the turn was built, the second builds it
once more with the size and the chat chosen on the card.

### Project

The book is cut into chunks; no model is called. **"Chunk size, tokens"** is
5000 by default. A chunk closes near that size, at the end of a paragraph; the
end of a chapter closes it sooner. Chunks are larger than in chunk-by-chunk
translation because the chat itself holds the context. Too large gets in the
way of fixes, since a fix turn rewrites a chunk whole.

The target language and the file suffix are set in the same card. Write the language the way the model's instructions
expect it: "German" with English instructions, «немецкий» with Russian ones.

The size is recorded in the project, and marking the narrators in the passport
re-cuts the book at that same size.

### Preparation: the glossary and the passport

The model reads the whole book and answers three requests in **one** chat:
names (characters, places, ships, organisations), terms, and the book's
passport.

If the passport says several narrators tell the book in the first or second
person, a **fourth request** appears after its answer: where the point of view
changes. It goes to the same chat, where the book already is. Sent through agy
or by API, the program asks it by itself; by hand, paste it into the same chat
as the first three. Without such a map every chunk is marked "narrator
undetermined", and the translator is told to avoid gendered forms around "I".
A story told in the third person, or by one narrator, needs no map, and there is
no fourth request.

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

The buttons are **"Build the requests"**, **"Send through agy"** or **"Send by API"** while answers
are missing, and **"Apply"** once every answer is in.

"Apply" writes the glossary at once, with no entry-by-entry decisions: there are
hundreds. Before that it checks every entry:

- every form of a word must be found in the text as a whole word, the way the
  translator's hints will find it;
- a word below the "At least, chunks" threshold is dropped with all its forms;
- a form an earlier entry has already named is dropped;
- if the translation came from the previous book, its quote is looked for there.

The answer to the fourth request goes into the passport as the point-of-view
map, and the chunks are cut anew on its boundaries: nothing is translated yet,
so nothing is lost. A chunk across a change of narrator would otherwise get one
of the two.

A report stays under the step: how many entries there are and what was dropped,
with reasons. Entries whose quote could not be found in the previous book need a
check by hand. In the glossary editor the filter **"not confirmed by the earlier
book"** gathers them. An entry marked checked leaves it.

The forms of a name become linked entries ("= Full Name"). The forms of a term
become separate entries with the same translation. The passport goes through the
same checks as the usual passport stage.

After preparation, open the glossary and the passport and look them over. If
there is still no point-of-view map where one is needed (the passport was
corrected by hand, say, or prepared before the fourth request existed), the
monitor says so before translation and offers a **"To the passport"** button:
the boundaries are asked for there, by a request of their own. Translating
without the map is possible too.

### Reference check against the series' previous book

The **"Reference check"** button on the glossary editor's toolbar. It opens,
under the toolbar, the same card the monitor's steps have: options, "Build the
requests", the sending tabs, "Send", "Apply". While the glossary has
unsaved edits the card is unavailable: the requests are built from the saved
file. The reference check and the clean-up also work for a book translated chunk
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
- **"replace earlier findings"**: drop the findings of the previous assessment.

Only the translation and the gender are taken from the previous book. Every
change's quote is looked for in the previous book, and a change whose quote is
not found is dropped. The rest become findings in the glossary editor. The line
above them begins "Checked against the earlier book’s translation", and a change
reaches the glossary only when you accept it.

### Clean-up

The **"Clean-up"** button in the glossary editor; the card is the same as the
reference check's. For an overgrown glossary the model proposes what to delete.
**"Keep words"** is how many words should remain, 800 by default. Words are
counted, not entries: every form has an entry, and in a book with grammatical cases
there can be three times as many. The card says how many words there are now; under
800 no clean-up is needed.

The removals become findings in the glossary editor too, and nothing is deleted by
itself. There is one finding per word, listing the forms that go with it. A word
stays if any of its entries is marked "checked".

The forms of a name are the entries linked to its main one ("= …"); the forms of a
term are the entries with the same translation. So the rule is the same for every
language. Two names translated alike ("Joe" and "Jo") are not taken for one word.

### Translation

Each turn sends several chunks. The chat holds everything translated before
them.

- **"Chunks a turn"**: 10 by default.
- **"Turns"**: how many turns to send through agy or by API. Empty means to the
  end of the book.
- **"new chat"**: the next turn opens a new chat, whatever the size of the
  current one.
- **"no summary"**: the new chat opens without the old one's summary of
  decisions (see below).

The line above the buttons shows the chat: **"Chat 2: ~412,000 of 850,000
(measured) · through agy"**. Each turn's answer is checked and written into the
project at once. Chunks that failed the check are listed under "To ask for
again" and go first in the next turn. If nothing of a turn is accepted, the
sending stops.

On the **"By hand"** tab:

1. **"Build a turn"** — the card's main button. The label on the turn says where
   it goes: **"into the same chat"** or **"into a NEW chat"**.
2. **"Copy"**, and paste the turn into the model's chat.
3. Paste the whole answer into the field. If the answer broke off midway, ask
   the model to continue and paste both pieces one after the other.
4. In **"Chat in the console, tokens"**, enter the chat size the console shows
   after the answer. The model's reasoning stays in the chat, and the program
   cannot see it. Without this number the program may open a new chat too late.
5. **"Save and import"**. The next turn is built by itself, unless the chat is
   nearly full.

### The glossary in a chat

A chat is given the glossary differently from a chunk translated on its own:

- **At the head of the chat, the whole glossary**, a line per word: original,
  translation, gender, the start of the note. Case forms and other forms are left
  out: the model knows the word in any form, including one the glossary does not
  have. A form stays only when it is translated in its own way ("Johnson" beside
  "Maria Johnson").
- **In each turn, one short reminder** for all its chunks: the words found, their
  translation and gender, without notes.
- **A glossary edit made mid-chat** arrives with the next turn, which carries new
  and changed entries. The chat is not told of a deleted one.
- **A passport edit made mid-chat** arrives with the next turn too: a new or
  corrected note, dossier or rule. Of a note you have dismissed or deleted the chat
  is told that it no longer holds. What is already translated does not change. A
  chat opened before this was possible does not learn of the changes.

How the glossary is given is settled when a chat opens and holds to its end. Full
hints beside every chunk remain in chats opened earlier, in fixes by API without
the book, and where the glossary would take more than a quarter of the chat. To
have them back in new chats, use `--glossary chunks` or the `batch.wholeGlossary`
setting.

### Changing chats and the summary of decisions

When a chat nears its limit, the next turn opens a new one. The threshold is
`batch.epochTokens`: 850 thousand by the program's count, about 980 thousand by
Gemini's. The start of the new chat carries the book translated up to that
point, as much as `batch.seedTokens` allows. Fixes by API are the exception: their
new chat opens without the book.

Whatever the old chat decided on its own, the new one does not see: names and
words outside the hints, who addresses whom how, the characters' voices. So
before the switch the old chat is asked to sum up its decisions, and the new
chat opens with that summary.

- Through agy and by API this happens by itself.
- By hand: when the chat line says **"the chat is nearly full"**, press **"Ask
  for the summary of decisions"**. Paste the request into the **same** chat and
  the answer into the field under it. The next turn opens a new chat with the
  summary.

If the chat was opened by hand and the next turn goes through agy, the program
asks whether to open a new chat without a summary: agy cannot continue a chat it
did not start. Press "Cancel" to ask for the summary by hand first, in the same
chat. Or go on from the "API" tab: it can continue any chat.

### Assess translation

The same phase as in chunk-by-chunk translation: the model reads the finished
translation whole and finds what is wrong. The findings are decided in its
card. If the large model in the settings is agy, the assessment also runs on
the subscription.

### Fixes

Chunks with accepted assessment advice go back into the chat: the advice and the
current translation. The phase works like translation, except that the main
button here is **"Send the fixes"** and, on the "By hand" tab, **"Build a fix
turn"**. A fix turn does not rewrite a
chunk you have edited by hand.

### Export

Assembles the text, as after chunk-by-chunk translation. The FB2 is assembled on
the "Book" tab.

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
  stops the work. The next run carries on from what is missing.
- agy compacts a conversation by itself when it fills up, and the chat would
  then hold a retelling of the book instead of the book. So the compaction
  threshold is raised to 950 thousand.

### agy in the settings

agy is the "CLI agents" card in the settings: whether it is installed, its
default model, and the quota left. The model chosen there is marked ★ on the
"CLI agent" tab. If the large model's card says "How to send by default: CLI
agent: agy", a book that has not picked its tab sends the passport, the assessments
and the translation through agy.

One such request may be up to 800 thousand tokens, rather than a free API's
per-minute quota. For Claude and GPT models it is 500 thousand: they count the
same text as about 1.7 times as many tokens as the program does, and Gemini as
about 1.15 times.

## Through claude

claude is Claude Code, Anthropic's command-line agent. Install it and sign in to
it yourself, once, in a terminal. The program starts that same `claude`; it does
not see or keep your sign-in.

> A subscription's limits assume ordinary individual use. Use this at your own
> risk. The quota is shared with your own work in Claude Code.

The default is Sonnet 5.6 with `high` reasoning; the settings or the card's lists
change both. The models are the ones Claude Code offers your subscription.

How it differs from agy:

- It is run without tools and without your Claude Code settings, plugins and
  CLAUDE.md, in an empty folder of its own, and adds only a few hundred tokens to
  a chat.
- A long message goes whole, not as files.
- An API key in the environment (`ANTHROPIC_API_KEY`) is not used: requests go on
  the subscription.
- Should Claude Code compact the conversation all the same, the run stops: open a
  new chat. The threshold is 1 million tokens.

For scale: a turn of 10 chunks, 22 thousand tokens by the program's count, was 35
thousand by Sonnet's, took three minutes and moved a Pro plan's five-hour limit by
about one per cent.

## By API

The "API" tab sends the chat to the large model's provider: Google, your own
computer, "Another service" or an OpenAI-compatible address. Keys and addresses
come from the settings. The large model's provider is chosen first. If the large
model is on an agent, it is Google, with the model the card keeps for the API.

For Google the model is picked from the list the service gives your key, those
with a window of 100 thousand tokens or more. For the others its name is typed.
A strong model is needed: a small one translates worse in a chat than chunk by
chunk.

An API keeps no conversation, so **every turn sends the whole chat again**: the
earlier turns and answers, from the project's folder. The rest follows from
that:

- **Cost.** It is charged at your key's rates. Many services read the repeated
  beginning of a chat from a cache and charge less for it. The log says after
  every turn how much came from the cache. The tokens are added to the project's
  "Token usage".
- **How much goes.** Under the send button it says how many tokens the next turn
  sends with the boxes as they are ticked. A new chat for translation is not
  always smaller than going on: it opens with the translated part of the book. A
  new chat for fixes by API opens without it: every chunk brings its original,
  translation, hints and advice, and the book around them would cost many times
  more. Translation does not go on in such a chat; it gets a new one, with the
  book. If a summary is wanted, the whole old chat goes once more first. So in
  fixes by API "new chat" and "no summary" are ticked from the start; both can be
  unticked.
- **The size of a chat.** It is set for each provider, in the settings, as
  "Chat limit by API" on the provider's card; the "API" tab shows it. One request
  cannot be larger either. Set it 10–15% under the model's
  window: a model usually counts a text as more tokens than the program does. A
  model on your own computer has the window its server was started with
  (`--ctx-size` in llama-server). On a free key, set no more than the service
  takes in a minute. An empty field is the common "Limit for one large request"
  from the settings (200 thousand: what free Google takes in a minute). The value
  holds for every book. The lower the
  limit, the more often a new chat opens, for translation each time with the
  translated part of the book and the summary of decisions. A book over the limit is not sent for
  preparation by API, and the program says so before the request.
- **The size of a turn.** An answer cannot be longer than the large model's
  answer length limit, and reasoning spends the same allowance. If there are so
  many chunks that the answer would not fit, the turn takes fewer than "Chunks a
  turn" says. So it does when the chat limit is small. If an answer breaks off all the same, its whole chunks are accepted
  and the rest go into the next turn.
- **Reasoning** does not stay in the chat, which grows only by turns and answers.

## From the command line

Everything is also available as commands. The interface runs exactly these, and
the log on the right shows which.

```bash
node src_v4/tools/prep.js init txt/Book.txt [--lang LANGUAGE] [--suffix CODE] [--tokens N] [--mode chat|chunks]
node src_v4/tools/prep.js build Book [--reference txt/Book1_rus.txt]
node src_v4/tools/prep.js run   Book [--via cli|api] [--provider NAME] [--model NAME] [--effort LEVEL]
node src_v4/tools/prep.js apply Book [--only glossary|passport|pov] [--min-chunks N] [--replace]

node src_v4/tools/reference.js build Book txt/Book1_rus.txt [--parts N] [--book] [--separate]
node src_v4/tools/reference.js run   Book
node src_v4/tools/reference.js apply Book [--replace]

node src_v4/tools/glossary_prune.js build Book [--target 800]
node src_v4/tools/glossary_prune.js run   Book
node src_v4/tools/glossary_prune.js apply Book [--replace]

node src_v4/tools/batch.js run    Book [--size 10] [--turns N] [--new-chat|--same-chat] [--no-summary] [--via cli|api] [--model NAME]
node src_v4/tools/batch.js run    Book --fix
node src_v4/tools/batch.js run    Book --via api --dry-run   # how much would go; sends nothing
node src_v4/tools/batch.js next   Book [--size 10] [--from N] [--new-chat|--same-chat] [--file] [--force]
node src_v4/tools/batch.js fix    Book
node src_v4/tools/batch.js import Book [--chat-tokens N]
node src_v4/tools/batch.js summary Book
node src_v4/tools/batch.js drop   Book   # take a built turn back
node src_v4/tools/batch.js status Book

node src_v4/tools/rechunk.js Book --tokens N
node src_v4/main.js --stage=export --file=txt/Book.txt
```

`Book` is the project's name, the book's file name without the extension. On
every `run`, `--via` chooses who sends: `cli` is an agent, the default, `api` the
large model's provider. `--agent agy|claude` names the agent; without it, the one
holding the chat goes on, and a first chat is agy's. `--provider google|local|groq|openai` names another
provider for the API; `groq` is "Another service", `openai` the large model's own
address. The tab chosen in the interface does not affect the commands. The book
remembers `--size`, separately for translation and for fixes, and later turns
take it until another is given; in the interface the field shows what was
remembered. `--same-chat` ("same chat" in the interface) sends the next turn
into the current chat even when the estimate says it is full, for when the
console's own count shows room still. A chat that has written its summary
cannot be gone on with this way. What the interface does not have:

- `prep.js apply --only glossary|passport|pov` applies only the glossary, only
  the passport, or only the point-of-view map;
- `batch.js next --from N` starts at chunk N;
- `--glossary whole|chunks` on `run`, `next` and `fix` sets how a chat opened by
  this turn is given the glossary: whole at the head, or as hints beside every
  chunk;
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
| `reference/…`, `prune/…` | the same for the reference check and the clean-up |
| `*/build.json` | when and from what a request was built; it tells old answers apart |
| `*/chat.json` | who sent it, the agent's conversation and the tokens spent turn by turn |
| `batch/turn_NNN.txt`, `answer_NNN.txt` | translation turns and their answers |
| `batch/summary_N.txt` | chat N's summary of decisions |
| `batch.json` | the batches' state: the chat, the turns, what to send again, the agents' conversations |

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
- `batch.wholeGlossary`: give a new chat the whole glossary at its head (true).
- `batch.answerToFile`: the same as `--file`, for every turn.
- `chatTokens` of each provider (`logic_model`, `google_model`, `groq_model`, and
  `book_model` for the large model's own address): the chat limit by API; 0 is
  the common one. Changed on the "API" tab and in the settings.
- `pipeline.bookCallTokenBudget`: that common limit (200,000); changed in the
  settings.
- `agy.model`: agy's default model; chosen in the settings.
- `agy.bookTokenBudget`, `agy.bookTokenBudgetClaude`: the limit of a large-model
  request through agy (800,000 and 500,000).
- `agy.inlineBytes`, `agy.partBytes`, `agy.partLines`: from what size a message
  goes as files, and how large those files are.
- `agy.bin`, `agy.compactAt`: the agy command and the conversation's compaction
  threshold.
- `claude.model`, `claude.effort`: claude's default model and reasoning level;
  chosen in the settings.
- `claude.bookTokenBudget`: the limit of a large-model request through claude
  (500,000).
- `claude.bin`, `claude.compactAt`, `claude.maxOutputTokens`: the claude command,
  the compaction threshold, and the most one answer may take with its reasoning.
