# prozetta

prozetta translates fiction with language models. Decisions that must hold for
the whole book are made once: how names and terms are spelled, the narrative
person, forms of address, the gender of each character. The program runs
locally, through a web interface in the browser.

A book can be translated in two ways:

- **chunk by chunk**: each part is translated by a request of its own and is
  then checked. A free Google key or a local model is enough;
- **in a chat**: a model with a million-token window holds the whole book in one
  chat and translates it in turns, with what it has translated so far in view.
  The translation comes out more consistent, but it needs a strong model:
  through a command-line agent, agy or claude, on a subscription, by API with a key, or by
  hand, through a web console such as Google AI Studio.

The mode is chosen per book and can be switched at any time: both write into
the same parts, glossary and passport.

[Русская версия](README.ru.md)

![The monitor: the pipeline, the Translation phase card and the chunk map](docs/img/monitor.en.png)

*The monitor for Jules Verne's* Around the World in Eighty Days *(public domain),
translated from French into Russian. All 63 chunks are translated, and the
"Next" line points at the assessment's findings.*

## The problem

A book does not fit into a single model response, so it is translated in parts
of a few thousand characters. When the parts are translated independently, the
translation loses its unity. A character's name acquires several spellings,
informal address turns formal, a minor character changes gender. None of this
can be resolved from inside a single part: the information needed lies in other
parts of the book.

## The approach: chunk by chunk

The work is split into two levels.

**The book level.** Before translation, the program builds two documents from
the whole text:

- **the glossary**: names, places and terms with their agreed translation,
  gender and a note;
- **the passport**: narrative person and tense, forms of address, the cast with
  genders and short dossiers, how direct speech is set.

**The part level.** Each part is translated separately. Along with it, the model
receives an extract of the glossary, only the terms that occur in that part, and
the relevant parts of the passport. A separate model request checks the draft.
Depending on its score, the part is accepted, corrected or translated again.

Two requests read the book as a whole. The glossary assessment runs before
translation, the translation assessment after it. They find what cannot be seen from a single
part: inconsistent terms, a broken register, errors of meaning.

Findings are not applied automatically: a person accepts or dismisses
each one. Accepted findings are queued on their parts, and the next translation
run corrects only those parts.

Some of the work is done without a model:

- counting where terms occur;
- working out who narrates each part, from names mentioned and the rotation of
  chapters;
- checking how direct speech is set.

## The approach: in a chat

The glossary excerpt and the passport give a part the decisions made in advance.
But much is decided along the way: how to translate a word the glossary does
not have, who says "ty" to whom, how a character's voice sounds. Parts
translated separately each decide this their own way. In a chat the model sees
everything it has translated so far and keeps to its own decisions.

1. **Preparation.** The model reads the whole book in one chat and answers three
   requests: names, terms, the passport. The program checks the answer against
   the text: every form of a word must be found in it, and a word that occurs in
   a single part is dropped. If the series' previous book has a published
   translation, the names are taken from it, and each one's quote is looked for
   there.
2. **Translation in turns.** Each turn sends several parts, ten by default, into
   the same chat. The answer is checked, accepted parts are written into the
   project, refused ones go into the next turn.
3. **Changing chats.** When a chat nears the limit of its window, the old chat
   sums up its decisions: names outside the glossary, forms of address, voices.
   The new chat opens with that summary and with the text translated so far.
4. **Assessment and fixes.** The translation assessment is the same as in
   chunk-by-chunk translation. Parts with accepted findings go back into the
   chat with the advice and their current translation.

On the first twenty parts of Halting State, with the same model (Gemma 4 31B),
a blind assessment found half as many notable inconsistencies between parts in
the chat translation as in the chunk-by-chunk one: 3 against 6. But a small
model's prose suffers in large turns, so the chat is meant for strong models: in the
same check, Gemini 4 Neon made 2 notable errors in 20 parts against 18 for
chunk-by-chunk translation on Gemma.

Requests travel one of three ways, chosen by tabs. Through [agy](docs/CHAT.en.md#through-agy),
Antigravity's command-line agent, the program sends them itself. agy silently
truncates a message longer than about 190 KB, so long requests go as files, and
the program checks that the model read every one. [claude](docs/CHAT.en.md#through-claude)
(Claude Code) can carry them instead. [By API](docs/CHAT.en.md#by-api)
the chat goes to the large model's provider, whole again every turn, so a chat
begun any way can be continued like this. By hand a request is copied into a web
console and the answer is pasted back into the program. The answer goes through
the same checks in every case. Details: [docs/CHAT.en.md](docs/CHAT.en.md).

![The monitor in chat mode: steps and the translation assessment findings](docs/img/monitor-chat.en.png)

*The same book at the "Assess translation" phase. The assessment found 14 places
to fix: five are already fixed, two are queued, and seven wait for a decision.*

## Installation and start

You need [Node.js](https://nodejs.org). The program starts with one script:

```bash
start.bat          # Windows
./start.sh         # macOS, Linux
```

On first run the script installs the dependencies. It then starts the server
and opens `http://127.0.0.1:3457` in the browser. The port is set by the
`GUI_PORT` variable. The server accepts connections from the local address
only.

For newcomers there is a [step-by-step guide](docs/GUIDE.en.md), from
installation and a free Google key to a finished FB2 book, translated chunk by
chunk. The same guide opens
in the program under the "?" in the header.

## Models

The program uses models in two roles:

- **The main model** extracts terms, translates and checks parts. There are many
  requests, so cost and speed matter here.
- **The book model** makes the requests that read the whole book: the passport, the
  glossary assessment, the translation assessment. There are few such requests, and each
  takes tens or hundreds of thousands of tokens.

You can connect:

- **Google AI Studio.** The free tier is enough for a book.
- **A local server with an OpenAI-compatible interface:** llama.cpp, LM Studio,
  Ollama, vLLM. No key is needed and there is no content filter, so a local
  model can translate parts a cloud model refuses.
- **Any service with an OpenAI-compatible interface,** such as OpenRouter or
  Mistral. The address, key and model name are saved as a preset.
- **agy**, Antigravity's command-line agent, on a subscription, with no API key.
  It carries the requests of translation in a chat and can serve as the book
  model: a whole-book request may then take up to 800,000 tokens instead of the
  free API's 200,000. Google does not support using agy from other programs on
  consumer plans, so this is at your own risk.
- **claude**, Claude Code, on a Claude subscription, does the same work; a
  whole-book request may take up to 500,000 tokens. The quota is shared with your
  own use of Claude Code, and its limits assume ordinary individual use.

The book model can use a service of its own. Its card in the settings shows only
what works with the provider chosen: an agent's models and quota, Google's model
list, the thinking level for Google.

Keys are entered on the settings page. They are stored in
`src_v4/config.overrides.json`, which git does not track.

## How a book is translated

In a chat, the monitor's steps are: project, preparation, translation in turns,
translation assessment, fixes, export. They are described above and in
[docs/CHAT.en.md](docs/CHAT.en.md). What follows are the steps of
chunk-by-chunk translation.

1. **Extraction.** The program reads the book part by part and records names,
   places and terms.
2. **Glossary.** What was recorded is merged into one list, which a person
   checks and corrects.
3. **Glossary assessment.** The book model checks the list against the text and
   proposes changes: a translation, a gender, a note, a link between forms of one
   name.
4. **Passport.** The book model determines the book-level decisions, and a
   person checks them.
5. **Translation.** Parts are translated in order, each through the check loop.
6. **Translation assessment.** The book model reads the finished translation and
   lists findings with verbatim quotes.
7. **Export.** The book is assembled into a text file or into FB2 with a cover
   and a table of contents.

Steps 3, 4 and 6 are optional: the book can be translated without them, but
with them the translation is more consistent.

### The check loop for a part

The check gives a score from 0 to 10 and says separately whether the translation
is acceptable as a whole (`like`):

| Check result                 | Action                       |
|------------------------------|------------------------------|
| score ≥ 9.1 and `like = 1`   | the translation is accepted  |
| score ≥ 7.5 and `like = 1`   | the translation is corrected |
| score < 7.5 or `like = 0`    | the part is translated again |

A part gets at most ten attempts, of which at most three are fresh translations.
If no attempt is accepted, the best one is kept. If the translator and the check
never agree, the part is marked as disputed and left to a person. An interrupted
translation resumes from the part where it stopped.

### Whole-book requests

A whole-book request is usually limited not by the model's context window but by
the provider's quota on input tokens per minute. On the free Gemini tier this
quota is stated as 250,000 tokens, but the actual limit is lower. Measured on
gemini-3.8-flash in October 2026: a request of 200,000 tokens (as counted by
`countTokens`) went through, while requests from 225,000 up were refused,
including after several idle minutes. The limit did not depend on the language
of the text.

So by default a request is limited to 200,000 tokens (`bookCallTokenBudget`). For
paid tiers and other providers it can be raised to their own limits.

If a request does not fit the quota, it can be run by hand:

1. the program builds the prompt;
2. the prompt is pasted into a web console, such as Google AI Studio;
3. the answer is pasted back into the program.

An answer obtained by hand goes through the same checks as one from the API.
Only by hand can the original be sent along with the translation. The prompt
doubles in size, but it finds errors of meaning.

### Forms of one name

A book refers to one person in several ways: "Maria Johnson", "Johnson", "Ms
Johnson". Each form stays a separate glossary entry, because it is found in the
text by its own spelling. One entry is made the main one, and the
others become its name forms: a form's note reads `= Maria Johnson`. A form takes
its gender and note from the main entry and keeps only its own translation.

The glossary finds likely forms of one name and shows them as a card, where the
main entry and the forms are chosen together. The glossary assessment can also propose a
link. Details: [docs/GLOSSARY.en.md](docs/GLOSSARY.en.md).

### Corrections

The correction queue holds:

- accepted translation assessment findings;
- corrections written by hand for one or several parts. Parts are chosen by
  number, by range, or by searching the translation or the original.

The next translation run corrects only the parts that have corrections, with the
same check loop. Everything that changed the translation is recorded in the
history, and any change can be undone.

## The interface

Each screen has an article about it, opened by the "?" in the header. The same articles
are in `docs/`.

- [Projects](docs/PROJECTS.en.md): the loaded books. The encoding of a `.txt`
  file is detected automatically. Translating the same book into another
  language reuses the chunking and extraction already done.
- [Monitor](docs/MONITOR.en.md): the "In a chat" / "Chunk by chunk" switch, the
  state of the book, a recommended next step, the chunk map, translation assessment
  findings, the correction queue, the run log, token spend.
- [Glossary](docs/GLOSSARY.en.md): the term table with search, filters and the
  assessment; a check against the series' previous book's translation, and clean-up
  of an overgrown glossary.
- [Passport](docs/PASSPORT.en.md): the book-level decisions, open to editing.
- [Chunk editor](docs/CHUNK.en.md): original and translation side by side, the
  findings for that part, search and replace across the book.
- [History](docs/HISTORY.en.md): every change to the translation, with the
  difference shown and an undo.
- [Book](docs/BOOK.en.md): FB2 assembly. The book model marks the headings of
  parts and chapters, and the outline can be corrected by hand.
- [Translating in a chat](docs/CHAT.en.md): the monitor's steps in that mode,
  agy, and carrying requests by hand.

![The projects screen: a translated book and its copy for German](docs/img/projects.en.png)

![The chunk editor: a finding above the original and the translation](docs/img/chunk.en.png)

## Languages

The target language is set when a project is created and is passed to the model
as a string, so any language the model knows will do.

The calculations made without a model depend on the source language: the
glossary editor guesses a character's missing gender by counting the pronouns
after their name. Built-in tables cover English, Russian, Ukrainian, Polish, German,
French, Spanish, Italian and Portuguese. For other languages the program asks
the model for a table and accepts it only if the text bears it out: for example,
words named as frequent must actually be frequent. Accepted tables are stored in
`src_v4/language_profiles.json`. If the language cannot be determined, the
program reports that the value was not measured rather than passing off an
empty count as a result.

## Command line

The interface runs the same commands that are available from the command line,
and the monitor's log shows which one. Several books can be processed at the
same time.

### Translation in chunks

```bash
node src_v4/main.js --stage=<stage> --file=txt/My_Book.txt [--model=google|local|custom]
```

`--file` is required: it identifies the project. `--model` picks the main
model's provider for this run; without it, the one chosen in the settings is
used.

```bash
node src_v4/main.js --stage=extract   --file=txt/My_Book.txt --lang=German --suffix=de
node src_v4/main.js --stage=glossary  --file=txt/My_Book.txt   # glossary assessment
node src_v4/main.js --stage=passport  --file=txt/My_Book.txt
node src_v4/main.js --stage=povmap    --file=txt/My_Book.txt   # where the narrator changes
node src_v4/main.js --stage=translate --file=txt/My_Book.txt   # [--only=new|advice]
node src_v4/main.js --stage=review    --file=txt/My_Book.txt   # translation assessment
node src_v4/main.js --stage=export    --file=txt/My_Book.txt   # → txt/My_Book_de.txt
```

The target language is set on the first run and stays with the project.
`povmap` is needed only when the passport found several narrators in the book:
the model marks where the point of view changes, and the program re-cuts the
text while nothing is translated. The assessments (`glossary`, `review`) change
nothing by themselves: their findings are accepted in the interface. `translate`
translates new chunks and fixes chunks with accepted advice; `--only=new` does
only the first, `--only=advice` only the second. That is how the interface runs
them: as the Translation and Fixes steps. `--book-via=cli|api` (with
`--book-provider=NAME` and `--book-model=NAME`) sends the whole-book requests —
the passport and the assessments — through agy or to a provider by API, not as the
large model's settings say.

Cloud keys can be passed in the environment variables `GOOGLE_API_KEY` and
`CUSTOM_API_KEY`.

### Translation in a chat

The chat commands take the project name, that is the book's file name without
the extension. Each has `run`, which sends the requests through agy, or with
`--via api` to the large model's provider, and `build`/`apply` for working by
hand: the requests are written into the
project's files, the answers are saved beside them and checked on `apply`.

```bash
node src_v4/tools/prep.js init  txt/My_Book.txt --lang German --suffix de   # the project, no model called [--mode chat|chunks]
node src_v4/tools/prep.js build My_Book [--reference txt/Book1_de.txt]     # preparation requests
node src_v4/tools/prep.js run   My_Book [--agent claude | --via api]       # through agy, claude or by API
node src_v4/tools/prep.js apply My_Book                                    # glossary and passport into the project

node src_v4/tools/batch.js run    My_Book [--turns N] [--agent claude | --via api]   # turns through agy, claude or by API
node src_v4/tools/batch.js run    My_Book --fix                     # fixes from the findings
node src_v4/tools/batch.js next   My_Book                           # the next turn, by hand
node src_v4/tools/batch.js import My_Book                           # take in the answer
node src_v4/tools/batch.js status My_Book

node src_v4/tools/reference.js      build My_Book txt/Book1_de.txt  # check against the earlier book
node src_v4/tools/glossary_prune.js build My_Book [--target 800]    # clean up the glossary

node src_v4/main.js --stage=review --file=txt/My_Book.txt   # translation assessment, shared by both modes
node src_v4/main.js --stage=export --file=txt/My_Book.txt
```

Every option, and which of them exist only on the command line:
[docs/CHAT.en.md](docs/CHAT.en.md#from-the-command-line).

### Utility commands

```bash
node src_v4/tools/reset_to_stage1.js --file=txt/My_Book.txt   # drop the translation, keep the extraction
node src_v4/tools/glossary_hygiene.js --file=txt/My_Book.txt  # a report on the glossary; --apply fixes what cannot be wrong
node src_v4/tools/rechunk.js My_Book [--tokens N] [--dry-run]  # re-cut while nothing is translated
npm run migrate     # move old-style projects into projects/<book>/; -- --apply carries it out
npm run gui         # the interface server without the start script
npm test            # tests: parsing model answers, classifying failures, the translation loop on a scripted model
npm run i18n        # interface strings: both languages present, none unused
npm run routes      # every interface request has a handler on the server
npm run changelog   # every commit is recorded in the changelog, in both languages
```

## Configuration

Defaults are in [src_v4/config.js](src_v4/config.js). Changes made in the
interface are written to `src_v4/config.overrides.json`. The main parameters:

- `approvalScoreThreshold`, `redraftScoreThreshold`: the check loop
  thresholds, 9.1 and 7.5 by default.
- `bookCallTokenBudget`: the largest whole-book request, 200,000 tokens by default.
- `targetLanguage`, `langSuffix`: the default target language and file suffix.
  The language is written in the form the model's instructions expect:
  "German" with `promptLang: 'en'`, «немецкий» with `'ru'`.
- `promptLang`: the language of the instructions given to the model (`ru` or
  `en`), not to be confused with the target language.

Models of the Gemma 4 26B class and larger work well as the main model. With
parts of about 1,000 tokens, a reasoning model needs a context of about 32,000
tokens.

## Repository layout

```
src_v4/                 the pipeline
  main.js               command-line entry point
  config.js             parameters and defaults
  prompts.js            instructions for the models
  stages/               stages: extraction, glossary consolidation, passport,
                        glossary and translation assessment, translation loop
  core/                 models, project state, chunking, the glossary and links
                        between forms, the passport and narrators, direct speech,
                        assessments, the correction queue, history, book assembly,
                        token accounting, chat translation turns, the chat by agy and API
  tools/                translation in a chat (prep, batch, reference, prune),
                        utility commands and checks
src_gui/                the web interface over the same pipeline
  routes/               the server's routes, one file per part of the interface
  web/                  the page: main.js, screens/ (one module per screen),
                        ui/ (what the screens share), i18n.js, style.css
test/                   tests (npm test)
docs/                   help articles, one per screen
projects/<book>/        a book's state, glossary, passport and assessments
txt/                    source texts and results
```

Book texts and their translations never enter the repository: the `projects/`
and `txt/` directories and the key file are excluded in `.gitignore`.

## License

[MIT](LICENSE).
