# Changelog

Notable changes to prozetta. Newest first — both the sections and the entries
inside them.

Entries from 1.1.0 onward open with the fingerprint of their commit: a link in
the interface, an argument to `git show 5bba425` in a terminal. The 1.0.0 section
predates the practice and carries none.

## 1.2.0 — 2026-12-04

Three months of work after 1.1.0. The biggest change is a second way to
translate a book: in a chat, where a model with a million-token window holds the
whole book, prepares the glossary and the passport from it, and translates in
batches with the book so far in view — by hand in a web console or through the
agy agent, which can also serve as the large model. Around it, the glossary
learnt that one person goes by several names, takes a series' earlier book into
account and can be thinned; the passport gained notes for the translator and
point-of-view boundaries; the translation review's findings can be carried into
the glossary and the passport and fixed by hand across many chunks; and the FB2
gets its structure from the large model, correctable on the outline.

**2026-12-29**

- `12b13d5` — A glossary edit can reach the finished translation. After a new rendering or
  gender is saved, a strip appears above the table if translated chunks have the word;
  "Show" opens the list of changes, and the chunks you tick are queued for Fixes. Chunks
  with a form of the word the glossary does not list are found too, when they show the
  old rendering.
- `0ea79d7` — The translation assessment knows your decisions — which glossary entries are
  "checked" and which findings about the glossary and the passport you dismissed — and no
  longer argues with them. A finding dismissed on a chunk is about that place only. Earlier
  assessments, of the translation and of the glossary, are kept with their decisions in
  `reviews/` in the project's folder. The monitor shows how much of each translation
  assessment was dismissed, and says when more was dismissed than acted on.

**2026-12-28**

- `17d7fff` — The translation assessment can get the original through a CLI agent and by API
  too: the "With the original" box, with the request's size either way beside it. It is
  ticked for the start of a book and clear for the whole. On the command line:
  `--with-original`.
- `876733a` — An error message on a monitor card stays until you close it or try again. It
  used to vanish in about a second.
- `87131a6` — The monitor offers to assess the start of a book once a third is
  translated: the notes and glossary edits you accept help the rest. The model is told
  it has only the start, and at the end the monitor offers to assess the whole book.
- `42025a1` — The translation card names words left untranslated and their chunks. The
  check now sees letters with diacritics and a word before a punctuation mark. A word
  you have corrected leaves the list by itself.

**2026-12-27**

- `8ad871e` — A passport edit reaches an open chat with the next turn: new and corrected
  notes, dossiers and rules, and of a dismissed or deleted note, that it no longer
  holds. Chats opened earlier stay as they were.
- `1d2ab9d` — Notes accepted in another book of the series can be brought into this one's
  passport: the "Notes from another book…" button. They come as proposals and you
  decide each one. Rebuilding the passport no longer loses undecided notes you
  brought in.
- `814dc6d` — The passport and translation assessment requests no longer say "Reason step
  by step": the large model reasons by itself, as deep as its setting says.
- `866be17` — A name and a term that differ only by case ("Crystal" the character,
  "crystal" the material) are now two entries. The assessment can propose the
  missing name, the pair is not marked as a duplicate, and an import brings both.
- `093339e` — The glossary assessment compares the glossary with the passport: its notes
  and the characters' dossiers. Where a word, a name or a gender differs, the model
  decides from the book which is right. A correction to the passport comes as a
  finding with the changes marked, and "Accept" replaces the text in the passport at
  once. A "checked" entry outranks the passport.

**2026-12-26**

- `cdbf178` — The clean-up counts words, not entries: a word's forms are one row for
  the model and one finding for you, which lists the forms that go with it. A word
  with any entry marked "checked" stays. The glossary editor shows the number of
  words, and the card says when no clean-up is needed. Two names translated alike
  are no longer taken for one, at the start of a chat either.
- `7c35cae` — The glossary assessment goes by the book's mode. In a chat it looks for
  wrong translations and genders and for entries that catch another person first;
  new forms of known words, words from a single chunk and mere additions to notes
  are discarded. It no longer assumes the glossary was built in batches.
- `211fb7c` — A new chat is given the whole glossary at its start, and each turn one
  short reminder instead of hints beside every chunk. The model now knows a word in
  a form the glossary does not list, and turns are smaller. A glossary edit reaches
  an open chat with the next turn. `--glossary chunks` brings the old way back.

**2026-12-24**

- `69df1ec` — The help says which tab a book opens on until it picks its own: the one
  set by "How to send by default" on the large model's card, "API" included.
- `db4b95e` — The agent is chosen on the "CLI agent" tab, agy or claude, with its
  model, quota and, for claude, the reasoning level. claude can also be the large
  model. When the agent is switched, the program asks before opening a new chat.
- `cea4c35` — A book can be translated in a chat through Claude Code: `--agent claude`
  in the command line, beside agy. A chat stays with the agent that opened it;
  switching opens a new one with the old one's summary of decisions.

**2026-12-23**

- `0be6ec4` — The model field for requests by API is wide enough for a long model name.

**2026-12-22**

- `e417ee6` — For fixes by API "new chat" and "no summary" are ticked from the start.
- `7c5f857` — A new chat for fixes by API opens without the translated part of the
  book: a one-chunk turn sends about 13 thousand tokens instead of 122. Translation
  gets a new chat with the book after it.
- `32d67ae` — "Take the turn back" and "Build again" stand beside a turn carried by
  hand, no longer in the ⋯ menu; a request on the whole book can be discarded. After
  a turn that opened a new chat, the next one goes on in it.
- `fd1863b` — When the glossary was made in a chat, chunks are no longer marked as
  having no terms, on the map, the project card or in the editor. The project card
  counts "Requests" in English too.
- `b023be2` — The README's screenshots show the current interface.
- `5d208d2` — The beginner's guide is written anew: its steps follow the monitor's
  phases, from installing the program to a book for a reader app.
- `41874d6` — The monitor names what waits for a decision as the next step: the
  glossary's findings and the passport's notes before translation; after it, it
  mentions the assessment. Without an agent a project is made in the mode shown as
  ticked. The target language is filled in beforehand and cannot be left empty. A
  book is cut into chunks in seconds, where a text of short lines used to take
  minutes. Confirmations are shorter, buttons carry no emoji, and the delete button
  in the glossary's table is no longer cut off.

**2026-12-21**

- `ad0f97f` — Findings are decided the same way on the monitor, in the glossary and
  in the passport: Accept, Dismiss, Done, Restore (a passport note has no Done).
  A decision is saved at once; Save is only for edits made on the page. The
  book's tabs count the findings still open, and moving one to the glossary or
  the passport opens that page on it. The interface and the help now use one set
  of words: assessment, request, turn, clean-up, main entry, name form.
- `3cd5773` — The "Assess translation" card has its button above the findings,
  not under them.
- `1f8d812` — The monitor's phase cards are laid out in named parts with room
  between them: how requests are sent, the chat, the options, the requests, the
  findings, the queue.
- `49ded56` — Chunk by chunk, the monitor's Fixes card names the main model
  that does the fixes, as the Translation card does.
- `9b12870` — Settings: agy has a card of its own, "CLI agents", with its
  model and quota. The large model's card asks how to send by default — CLI
  agent or API — and which API provider, kept apart. The chat limit by API is
  set on the provider's card; the API tab only shows it.
- `a1d59e5` — In a chat, requests carried by hand — the preparation's, a
  turn, the summary — look and work the same as the whole-book ones. After a
  project is created, the monitor goes on to the next phase.
- `df030be` — The passport, the narrator map, the glossary and translation
  assessments and the FB2 structure go the way the book's delivery tabs say —
  by hand, through a CLI agent or by API — on the monitor, the glossary, the
  passport and the book pages. The separate "Run by hand" box is gone: by
  hand, the request is built and its answer pasted in the same place as the
  chat's.
- `b316483` — From the command line, `--book-via=cli|api` sends one run's
  whole-book requests (the passport, the reviews) through agy or to an API
  provider, whatever the large model's settings say.
- `640661d` — Accepting a finding on the monitor no longer switches the card to
  Fixes while other findings are still to decide.
- `a03d312` — The monitor has one map of phases for both modes: Project,
  Glossary and passport, Translation, Assess translation, Fixes, Export. The
  phase chosen has a card with what to do next, one main button and a ⋯ menu;
  a button that cannot be pressed says why. The mode is picked when the
  project is created, and switching it later offers to cut the book again
  while nothing is translated. Translation and Fixes are separate in both
  modes. The log folds away.
- `b87a0e6` — From the command line: `prep.js init --mode chunks` creates a
  project for chunk-by-chunk translation, cut at that mode's size, and
  `--stage=translate --only=new` or `--only=advice` translates new chunks or
  fixes advised ones, not both.
- `fcdc9f3` — A book's screens are tabs in the header, the same on each of
  them: Monitor, Glossary, Passport, Book, History. The "?" for the screen's
  article is in the header too. Questions before an action are the program's
  own dialog instead of the browser's: one that loses work names the action on
  its button and starts on "Cancel"; translating a project into another
  language asks for the language and the suffix in one dialog.
- `6697f7c` — The interface's sizes and colours come from one set of values,
  so screens built from now on match. Most of it looks as before; some text
  is half a pixel larger and cards are a little less rounded.
- `668c098` — The interface's code, one file of 6,300 lines, is split into
  modules the browser loads as they are: one per screen, plus the parts the
  screens share. Nothing on screen changes.
- `359bd67` — The Russian interface calls a chunk «кусок» everywhere: the
  chunk editor, a cell's tooltip, the project card and the passport still said
  «чанк». A test now holds the interface to one word per thing.

**2026-12-19**

- `832db99` — `start.bat` and `start.sh` no longer open the browser before the
  server is up: the server opens it itself once it is ready. Started a second
  time, it says the port is taken and opens the page already running.

**2026-12-18**

- `7018dd3` — A batch run through agy found running when the monitor opens —
  after a reload, or started in another tab — has its quota refreshed after
  each turn and at its end too.
- `9b93e2f` — On the monitor the box for running a call by hand no longer
  folds itself, losing the built prompt and the pasted answer, on coming back
  from a web console to the tab.

**2026-12-17**

- `0ed0125` — In a batch run through agy the quota in the card is asked again
  after each turn, not only when the whole run ends.

**2026-12-16**

- `9abbed5` — Comments in the code no longer name the book their measures were
  taken on: the measures stay, the book is now "one book" or "one series".
- `702a453` — The glossary editor draws its rows 200 at a time, the next as the
  list is scrolled. Opening, filtering and searching a large glossary no longer
  wait two or three seconds.
- `d72de9b` — The server prepares a glossary for the editor ten times faster:
  1.3 s instead of 13.5 for a glossary of 2269 entries. The book is read into
  words once and each entry looked up among them, not searched for over the
  whole text; the hygiene takes the counts already made and skips the genders
  the editor does not show. The answer is the same to the byte on every book.

**2026-12-13**

- `603bac2` — A built turn can be taken back while it has no answer imported:
  "Take the turn back" on the card and `batch.js drop`. Everything returns to
  how it was before "Build a turn" was pressed, and the next turn is built in
  its place. An answer already saved for a turn taken back or rebuilt is set
  aside as `dropped_answer_…`, and the new turn of the same number does not pick
  it up.

**2026-12-12**

- `0e6a9a3` — The monitor no longer sticks until F5 when it missed the end of a
  run — a background tab Chrome put to sleep, say, or a restarted server. While
  a run goes it asks the server itself, and when the tab is looked at again it
  reads the grid and the chat card anew, changes from a terminal included.

- `a373c12` — A turn can go into the current chat even when the estimate says
  it is full: a "same chat" box on the batch and fix cards, `--same-chat` for
  `batch.js`. For when the console's own count shows room still. A chat that
  has written its summary cannot be gone on with this way.

- `252eeb1` — A chat remembers how many chunks go into a turn, for translation
  and for fixes apart. The monitor's field no longer falls back to 10 when the
  page is reloaded, and `batch.js` takes the last `--size` it was given until
  another is.

- `4cc4150` — Preparing a book in a chat asks where the point of view changes.
  When the passport says several narrators tell the book in the first or second
  person, a fourth request goes to the same chat, where the book already is;
  sent through agy or by API it is asked by itself, by hand it appears in the
  card once the passport answer is saved. "Apply" puts the map into the passport
  and cuts the chunks anew on its boundaries. Without such a map the translator
  is told to avoid gendered forms around "I", and the monitor now says so before
  translation, with a "To the passport" button.

- `59ef066` — A chat can be carried three ways, chosen by tabs on the chat card:
  by hand through a web console, through the agy agent, or by API through the
  large model's provider. By API every turn resends the whole chat, so any chat
  can be continued, and calls longer than five minutes are no longer cut off.
  Each provider has its own chat limit, set on the card. The card says how many
  tokens the next turn will send; in fixes by API, "new chat" also ticks "no
  summary", since a summary resends the whole old chat. The fixes step speaks of
  fixes: chunks to fix, its own last turn, "Send fixes", and a turn of a chat
  agy or an API held is not offered for pasting into a web console. A local
  model's name may hold spaces. agy is asked for its quota far less often, which
  makes its requests to sign in again rarer on a flaky connection to Google.

**2026-12-05**

- `23056be` — The README describes both ways to translate: translating in a chat
  has its own section beside chunk by chunk, with a screenshot of the monitor on
  Jules Verne's "Around the World in Eighty Days" (public domain). The command
  line section lists every stage, including `povmap`, the chat tools with
  examples, `rechunk.js` and `npm run migrate`.

- `61edaf7` — The help inside the program shows tables. CHAT's list of project
  files is one, and its rows used to run together into a single paragraph.

- `ca5e2f5` — The monitor in chat mode. The agy model on the chat card is picked
  from the list agy offers, as on the large model's card, instead of typed by
  hand; the one from the settings is marked ★, and the quota shown follows the
  chosen model's family. The main model's line is hidden, since in a chat it
  translates nothing. While the translation review has findings nobody has
  accepted or dismissed, the monitor no longer recommends export, in either
  mode: Start is hidden, the line points to the review with a "To the findings
  ↓" button, and the Fixes step is not marked done. Export stays a click away
  on the roadmap. The Russian interface says «кусок» throughout, never «чанк».

**2026-12-04**

- `e47f868` — Marking the FB2 structure is visible while it runs: the card shows
  a banner with the model, the provider and a running clock, and after a "busy"
  answer, in how many seconds it retries and which attempt that is. You can
  leave the page and come back: the banner is there again, and the outline
  appears as soon as the call ends. A failure stays in the card until the next
  run. A second run, or a hand edit of the outline, is refused while one runs.

- `51caf34` — The large model's card shows only what works with the provider
  chosen. With Google, your own computer or another service, the empty address
  and key boxes give way to one line naming the card they come from and saying
  whether the key or address is set there. The thinking level shows only with
  Google, and with Google the card loads Google's model list and warns when a
  model's window is smaller than the whole-book request limit. A large model
  turned off keeps only its switch.

- `5656dc0` — The reference check against the earlier book's translation and
  the pruning of the glossary are run with the "Reference check" and "Pruning"
  buttons in the glossary editor, whichever way the book is translated. The
  same card the monitor's steps had opens under the toolbar: through agy the
  work is carried on to "Apply", and the findings appear in the list at once.
  The card is unavailable while the glossary has unsaved edits. The monitor's
  chat route no longer has these two steps.

- `9ddca64` — The series' earlier book's translation can be uploaded straight
  from the "Preparation" and "Reference check" cards with the "Upload…" button:
  the file goes into `txt/` with no project and is selected at once, and a file
  of the same name is selected rather than replaced. The front page no longer
  offers as a new book a file a project's preparation or reference check was
  built from.

**2026-12-03**

- `c54b490` — The help on translating in a chat is rewritten around the
  interface: the mode switch, the monitor's steps with their fields and buttons,
  agy or carrying by hand, changing chats with a summary; the terminal commands
  have a section of their own. The monitor's, settings' and glossary's help
  describe the chat mode and agy as the large model, and the beginner's guide
  warns that a new book opens in a chat and follows the chunk-by-chunk route.

- `a909109` — The line above the glossary's findings says where they came from:
  the glossary review, the check against the earlier book's translation, or the
  pruning. The filter "not confirmed by the earlier book" gathers the entries
  the preparation took from the earlier book without finding their quote there;
  an entry leaves it once marked checked. In the chat mode the glossary points
  to the monitor's "Reference check" and "Pruning" steps, and the monitor's Help
  button opens the article on translating in a chat.

- `678caf6` — The limits allow for how each model counts tokens: Claude counts
  the same text as about 1.7 times the program's count, Gemini as about 1.15.
  A large-model request through agy is now up to 800,000 tokens with Gemini
  and 500,000 with Claude or GPT (it was 900,000 for every model), and a chat
  opens a new one at 850,000 instead of 950,000. The chat card warns that
  Claude and GPT spend the quota fast: one book of about 1 MB took a third of
  Claude's weekly quota.

- `6c1cf74` — With agy as the large model's provider, its card in the settings is
  built for agy: the fields agy does not use are hidden, the model is picked
  from the list agy offers, and the quota left — week and five hours — is
  shown. The model chosen there is also the chat route's default, and the
  model kept for the API is no longer overwritten.

- `66f3226` — agy can be the large model's provider (Settings → the large model
  → Provider → agy): the passport, the glossary review and the translation
  review then go through the Antigravity subscription, with no API key, and a
  request may be up to 900,000 tokens instead of a free tier's 200,000. The
  model is named from `agy models`, such as `gemini-4-neon-high`.

- `cfb04a8` — The monitor's console fills the window again in a chat project: the
  chat card above the chunk grid had left it at its smallest height or taller
  than the window, changing as the card redrew.

- `6db9385` — A message longer than agy can take now reaches the model whole.
  agy keeps only the first ~192 KB of a message and drops the rest without a
  word, while reporting success: a new chat's seed, a long turn, a whole book
  for the preparation arrived cut. Such a message now goes as files the agent
  reads in order, and a turn that left one of them unread is failed instead of
  taken. The thresholds are `agy.inlineBytes`, `agy.partBytes`,
  `agy.partLines`.

- `69a1006` — The chat route in the monitor. A project has a mode, "in a chat"
  or "chunk by chunk", switched in the monitor's header at any time; a new book
  starts in a chat. Its roadmap runs from creating the project through the
  preparation, the reference check, pruning and batch translation to fixes,
  and Start does what the step needs next, through agy. Under the roadmap a
  card holds the step's options, agy's quota, the chat's size and the last
  turn's result, and the way by hand: each request to copy or download, its
  answer pasted back, batch turns built and imported. The chunk size is kept
  with the project (`prep.js init --tokens`, 5,000 by default; `rechunk.js
  --tokens`), cutting a book at that size takes seconds instead of minutes,
  and a batch turn holds 10 chunks by default.

**2026-12-02**

- `3fe6d71` — A help article on translating in a chat (`docs/CHAT.en.md`, last
  in the interface's help): the whole route in order, from creating the project
  to assembling the book, with every command's options, by hand or through agy.

- `ca76f49` — `node src_v4/tools/prep.js init txt/Book.txt [--lang] [--suffix]`
  creates a project from the book — cut into chunks, the target language set —
  without calling a model; until now only a stage of `main.js` created one, and
  every stage goes on to call a model.

- `bf829a7` — `reference.js run <project>` and `glossary_prune.js run <project>`
  send their prompts through agy as well, like `prep.js run`: answers are saved
  where `apply` reads them, a run after a failure asks only for what is
  missing, and an answer left over from an earlier request stops the run
  instead of being taken for an answer to the new one.

- `0f0f411` — `node src_v4/tools/batch.js run <project> [--turns N]` translates
  without a web console: each turn is built, sent through agy, saved as
  `batch/answer_NNN.txt` and imported, turn after turn. A chat is one agy
  conversation, so its earlier turns come from the cache; its size is agy's own
  count. When a chat is full, it is asked for its summary of decisions before
  the new one opens with it.

- `5d0167e` — `node src_v4/tools/prep.js run <project>` sends the prepared
  prompts through the agy command-line agent (Antigravity) instead of by hand,
  in one conversation, saving each answer as its turn ends; run again after a
  failure, it asks only for what is missing. The model and agy's auto-compaction
  threshold are in `config.agy`. Google does not support wrapping agy on
  consumer plans: use at your own risk.

- `f7ac707` — `node src_v4/tools/prep.js build <project> [--reference earlier_book.txt]`
  prepares a book in one chat of a model with a 1M window: the book once, then
  requests for names, terms and the passport, so the model sees every use of a
  word before deciding on it, instead of extraction chunk by chunk and
  consolidation thirty terms at a time. `apply` writes the glossary in its
  usual shape — the forms of a name linked to it, the forms of a term with the
  same translation — after checking every form against the text, dropping
  words found in only one chunk, and checking quotes from the earlier book
  there. The passport, in every route, is no longer given pronoun counts or a
  list of candidate characters: only the author's name from the book's
  description and the notes already accepted.

- `01f2142` — `node src_v4/tools/batch.js summary <project>` asks the batch
  chat, as it nears its limit, to sum up the decisions it has taken: names and
  words outside the hints, who addresses whom how, the characters' voices,
  recurring phrases. Saved as `batch/summary_N.txt`, the answer closes the
  chat, and the next turn opens a new one with the summary at its head — what
  the new chat used to lose along with the old one's turns.

**2026-12-01**

- `2d2ccc6` — A glossary entry can be marked checked: it is marked by itself
  when a finding on it is accepted or rejected in the glossary editor, and by
  the box in its row. The next review is shown it but may not change, remove
  or merge it away, and pruning leaves it; the editor's filter counts the
  checked and unchecked entries. The comparison with the series' earlier book
  ignores the mark, and now takes only translation and gender from that book
  — its notes describe the characters as that book left them — and no longer
  counts quotation marks around a ship's name as a difference.

- `b0b08e5` — Two requests to paste into a chat with a 1M window, for a
  glossary that needs more than one call can give it.
  `node src_v4/tools/reference.js build <project> <earlier-book.txt>` brings
  the glossary of a series' second book in line with the published translation
  of the first: an edit counts only if its quote is found in that book.
  `node src_v4/tools/glossary_prune.js build <project>` asks which entries a
  translator does not need — ordinary words, one-off details, scraps — so a
  glossary grown past use comes under 800; the forms of one word go together
  or not at all. Each has an `apply` that records the answer as the glossary
  review, to accept in the glossary editor.

- `b67ae89` — The batch chat goes on to 950k tokens before a new one is
  opened, up from 600k.

- `25acadc` — A book's invisible watermark is taken out as the source is read:
  ebookpoint hides one, 438 zero-width characters at a time, in the middle of
  words, and it made the chunks around it small and broke the words it sat in.
  `node src_v4/tools/rechunk.js <project>` cuts a project's chunks again at the
  size the settings now hold — a project keeps the size it was created with
  otherwise. Only before anything is translated; extracted terms and the
  point-of-view map are carried across, and the old files are kept.

**2026-11-29**

- `f25a9cc` — `node src_v4/tools/batch.js fix <project>` sends the chunks with
  advice queued on them — findings accepted on the review page — back to the
  batch chat to be corrected, each with its translation and the advice. A fix
  that would overwrite a hand edit, or that comes back unchanged with no word
  of why, is refused and asked for again; a fixed finding leaves the review
  list, as after the pipeline's own fix.

- `2556338` — Batch translation for a strong model in a console chat:
  `node src_v4/tools/batch.js next <project>` builds a turn of fifteen chunks
  to paste, `import` checks the answer and writes the accepted chunks, `status`
  shows how far the book and the chat are. The chat carries the book translated
  so far, so the translator sees its own earlier decisions. A chunk missing,
  cut off, without its last line or holding another chunk's text is refused and
  asked for again; stray markdown is removed. When the chat grows past 600k
  tokens a new one is opened, seeded with the book so far. With `--file` the
  model writes its answer to a file, and the import takes it from the downloads
  folder.

**2026-11-27**

- `ecf33d4` — Glossary and passport findings of the translation review carry
  what they propose: an edit of a glossary entry or a note for the translator.
  "Move to the glossary" and "Move to the passport" put it on that page as a
  proposal to accept or reject there; "Open …" is now only the link. A passport
  note can hold for a stretch of the book — "from a place…" and "up to a
  place…", found by searching the original or the translation — and each chunk
  is given only the notes that hold for it; the review sees these boundaries
  and can propose its own. The point-of-view map comes only from the model's
  quoted boundaries: the count of names in dialogue was dropped after it gave
  Halting State a wrong narrator in 23 chapters of 38, and maps it drew read as
  none. "Accept all" in the glossary editor takes every proposal that needs no
  choice. The reviews have no cap on the number of findings. An accepted
  finding moves from the review list to the fix queue.

**2026-11-23**

- `a884755` — The FB2 structure can be corrected by hand: "✎ Edit" under the
  contents on the Book page. A heading's level can be changed, a heading
  removed, a two-line title joined or split, a heading added from the candidate
  lines between two others, and any line of the translation found by search and
  made a heading — a long one or one ending in a full stop too. Marking again
  with the model keeps the hand edits.

**2026-11-11**

- `8c4a5d0` — Housekeeping: the Google client library the program imports is
  now declared as its own dependency, two unused ones are gone, and so is the
  second lock file — the launchers install with npm. The interface-strings check
  no longer reports as unused the strings chosen by a condition or kept in a
  table.

- `c46b831` — The interface server is split into one file per part of the
  interface, in `src_gui/routes/`, instead of a single file of three thousand
  lines. Nothing changes in how it behaves: the same requests get the same
  answers.

- `ed233c5` — The translation loop's rules — when to approve, fix, redraft or
  call a dispute — are separated from the model calls and can be checked on
  their own. The translation itself is unchanged. The run log no longer carries
  the `[DEBUG]` lines with the first hundred characters of every draft.

- `f764a89` — The program has tests: `npm test`. They cover reading model
  answers, telling apart the ways a model call fails, the glossary cheat sheet,
  the point-of-view map, and the whole translation loop run against a model
  that answers from a script. No key or network is needed.

**2026-11-03**

- `d1e5608` — Translation review findings: a typography finding now closes when
  the line is split by hand, and "Done" or "Dismiss" survives a second review
  even when the model quotes the same place a word earlier or later. A quote
  that crosses a line break is shown as the translation has it, breaks marked ⏎,
  so a complaint about a reply "run into the narration" that already stands on
  its own line is visible at a glance.

- `773f1bb` — The glossary can be imported from another book of the series: the
  "Import from project…" button in the editor. Only entries this book uses come
  across; new ones are listed with ticks, and where the two books render a name
  differently the series' choice is selected by default. Imported entries are
  marked "series" and have their own filter. The idea is Pavel's.

**2026-10-29**

- `bb409f2` — Leaving the glossary with unsaved edits: "Cancel" now keeps you on
  the page with the edits intact; before, it left just like "OK". The passport
  asks the same question now, and so does closing the tab.

- `7ade197` — Building the passport now also fills the Book page: title, author
  and blurb, in the target language. Only empty fields are filled — what you
  typed stays. Next to the title the page says whether it is the title of a
  published translation (worth checking) or one the model translated.

- `465bb91` — Headings in the FB2 can be marked by the large model: the "Mark the
  structure" button on the Book page. It sees only the short lines that could be
  headings, not the whole book, and recognises "Part One" or "Часть первая" in
  any language. Chapters now nest inside parts, and the resulting contents are
  shown under the button. If the model is busy, the request can be carried to a
  web console by hand.

**2026-10-26**

- `62e88a2` — The point-of-view boundaries are a separate request now. The
  passport no longer looks for them; when a book has several narrators and no
  chapter anchors to draw the map from, the passport page offers a call that
  finds them. Books with one narrator do not pay for the question.

- `6a30007` — The passport now holds notes for the translator: whatever else
  the model thinks a translator of this book should know — a book's own
  markup, recurring devices, traps. Each note is accepted or rejected on the
  passport page, and only accepted ones go into the prompts. Rebuilding the
  passport keeps your decisions.

**2026-10-13**

- `751ea4d` — A whole-book call may now carry 200,000 tokens by default instead
  of 170,000. Measured on the free Gemini tier: 200,000 tokens go through, from
  225,000 up are refused, although the error names the quota as 250,000. A
  setting you changed yourself stays as it is.

- `38d3c42` — The README is rewritten: it now starts from the problem and the
  design, in a plain register, and covers what has appeared since the last
  revision — linked forms of a name, hand-written corrections, a separate
  service for the book model, languages of the original.

**2026-10-12**

- `6729dd3` — A correction queued from the chunk page can go on other chunks at
  once: an "also on chunks" field (numbers and ranges) and a search of the
  translation or the original, with a preview — as on the monitor. Handy when a
  fault noticed in one chunk recurs wherever the same word stands.

- `f3cb16b` — The "Your own correction" block on the monitor did not appear: it had
  the same internal id as the hidden "Build the prompt" button, so the form was
  written into that button, wiping its label. The block has an id of its own now,
  and the button is whole again.

- `207bd50` — Corrections of your own: an instruction to the translator written by
  hand, on one chunk or several. On the monitor, a "Your own correction" block:
  the instruction, an optional quote, and the chunks — by number and range (`3,
  7-12`), by a search of the translation or the original, or both; "Show chunks"
  first shows where it will land. On the chunk page, a "Queue a correction"
  button: a phrase selected in the translation becomes the quote, and the chunk's
  queue is listed below with Remove. The correction joins the same queue as
  accepted review findings, and the next Translation run fixes it the same way.
  Untranslated chunks are named and skipped.

- `3407f0c` — The monitor help explains what the number on a translation-review
  finding means and why the list follows the book.

- `5cf3299` — Every translation-review finding now shows its rank by importance —
  "3/56", say. The model lists findings worst first, while the list on the monitor
  follows the book, and that order stays: it is easier to find your way in. The
  number is the finding's place in the saved review, so it does not shift as
  others are dealt with; reviews already saved get numbers too.

- `ef5ea7e` — Every badge on a project card has a tooltip now, saying what ✓, ~, ⏳,
  "extracted" and the spend line count. Only ⛔ had one before.

**2026-09-30**

- `1590d17` — Token usage now counts the model's thinking as output. Google reports
  it in the total only, so for gemma-4 on Google "output" showed half its real
  size and input plus output did not add up to the total: on Crystal Society, 2.7
  million tokens of thinking were visible only as that gap. A local server always
  counted thinking as output, and Google bills it as output. Usage already saved is
  shown settled the same way.

- `ae27494` — The book model's "Answer length limit" now defaults to 65,536 tokens
  instead of 16,384 — the models' own ceiling. Thinking spends the same limit as
  the answer, and with a high thinking level the old one could leave too little
  for the answer. A value already set in the settings stays as it is.

- `968bfc7` — The book model has a "Thinking level" setting: model decides, low,
  medium or high. For Google (Gemini) it is sent as the thinking level of the
  request; other providers ignore it. It is unset by default and the request is
  unchanged — models that cannot think (Gemma) refuse the field. Thinking shares
  "Answer length limit" with the answer, so raise that with a high level.

**2026-09-29**

- `cc27793` — Settings saved in the GUI take effect in the server's own checks at
  once, without restarting it. The server read the settings once, at start: a
  user raised "Limit of one large request" to 240,000, and the glossary editor
  still said a 233,000-token review would not fit 170,000, with the button left
  disabled. "Build the prompt" for the passport and both reviews, and the dossier
  length limit, held their old values the same way. The stages themselves, which
  run as separate processes, always saw new settings.

- `34b6616` — The glossary help is rewritten. It now opens with how the glossary
  reaches the translator — before each chunk the program looks for entries in it
  and hands over only those it finds — and explains from that why every spelling
  needs its own entry and why a clone takes its gender and dossier from the
  prime. Clones are shown by a before-and-after of the translator's cheat sheet,
  and the "people" card step by step. The examples used to be indented, and the
  help viewer ran them together into a paragraph; they are shown as blocks now.
  Three descriptions of things the program does not do are gone: a "junk" filter,
  a sort by frequency and a warning on deleting a row.

**2026-09-28**

- `1e1198f` — The "people: forms of names" filter gathers forms of a name of any
  length, not only one-word ones. A person whose every form had two words or
  more used to be left out entirely: "Ida Willie", "Ida Willie West" and "Mrs.
  Ida Willie West" stood as three separate entries. A form is now any name whose
  words, forms of address and articles aside, are all in a fuller one, and of two
  names with the same words ("Captain Zephyr" and "Zephyr") the one with fewer
  forms of address becomes the prime. "Mister" and "Missus" join the forms of
  address.

- `01a977f` — A long provider outage (500 and 503 errors, a dropped connection) no
  longer ends the run after a minute. After four quick retries the program tries
  again once a minute for up to ten more minutes and says in the log that it is
  waiting out a long outage. Across the run logs of every project, 12 of 114
  outages ended the run after two to eight minutes, while the fourth retry still
  rescued five — the outages were ending, just later.

- `cbd9afe` — A Google refusal on the per-minute input-token quota is no longer taken
  at once for "the prompt is bigger than the window". The same refusal comes when
  the window is merely full from earlier requests: a ~5,000-token chunk check on
  Crystal Society got it after three retries of a 500 and ended the run, although
  Google asked for a 33-second wait. The program now waits once as long as the
  API asks; refused again after that, the prompt really does not fit, and the
  stage stops with the same explanation as before. A whole-book call pays one
  pause for this, under a minute.

**2026-09-26**

- `5afe1c6` — Every line of the monitor's log starts with the local time it
  appeared, in a muted colour. You can see how long a chunk took and how long the
  model thought over one answer — eighteen minutes of waiting and a stage that
  had just begun used to look the same. Lines restored from the file after a
  restart get their time too (UTC turned into local).

- `2c4b797` — A dropped connection to the provider ("fetch failed") is now retried
  like a brief outage instead of ending the run. It used to end the translation
  at once: on Crystal Society, after five and a half minutes of waiting for an
  answer, while a 503 a minute earlier had been got past by a retry.

- `2e85e13` — When a provider is briefly unavailable and the request is retried, the
  log now shows the reason — "[503 Service Unavailable] This model is currently
  experiencing high demand", "fetch failed (ECONNRESET)", a timeout — rather than
  the request address. The Google client opens its error with the full address,
  the log kept the first 120 characters, and an overloaded model, a dropped
  connection and a timeout all looked the same — "Error fetching from
  https://…", as if Google were down altogether.

**2026-09-25**

- `57b8ad7` — A chunk on which the model reasoned until it ran out of output and
  gave no answer no longer ends the translation. The call is asked again once;
  if it is empty again, the chunk is left for the next run, a draft already made
  is kept, and the end of the stage lists such chunks. Three in a row still stop
  the stage — that is no longer chance. A local gemma-4 reasons about 12,000
  tokens per draft and twice in the first 13 chunks of Crystal Society did not
  stop before the server's context was full; each time, after 18 minutes, the
  whole run died. The message no longer points a local model at a
  maxOutputTokens it does not have: its ceiling is the server's context size.

- `f573979` — The glossary editor's "flagged" filter is now "errors" and shows only
  what the text and the glossary prove: absent from the book, a case duplicate,
  one name translated two ways, a "= …" link that does not work. Gender is out of
  it: on six glossaries the filter held almost nothing else, and it was nearly
  all wrong — the pronoun count called José, Stewart and the hero of Ryuker
  women on one to six pronouns a book, and the "conflicts" were surnames married
  couples share (Yan and Sakura Yan). The console report keeps it. The cheat
  sheet no longer drops gender from the full name beside such a surname either:
  Kay Coolidge goes out as feminine again; only "Coolidge" goes without.

- `6539030` — A "link" finding in the glossary review has a Duplicates button that
  opens the person's card right under it: the prime, its forms and the finding's
  entry already ticked as a clone, with the choice of note and gender and the
  shared-note tools. "Open the group" used to be missing for pairs like "Captain
  Zephyr" and "Zephyr", which no group gathered, since without the title both are
  one word.

- `0372b6c` — The glossary review proposes linking forms of one name instead of
  merging them. A merge of "Maria Johnson" into "Johnson" passed the lost-matches
  check (the surname is inside the full name) and deleted the entry with the full
  dossier; 24 of the 25 accepted merges in the Crystal Society review were of this
  kind. Such a merge is now shown as a link — in new reviews and in those already
  saved, without a new call. Which entry becomes the prime is the model's call:
  length cannot decide it, since "Old Growth" is longer than "Growth" and is its
  past version. A correction to a clone's note or gender is addressed to its
  prime, and Link carries the clone's note and gender to the prime when the prime
  has none.

**2026-09-24**

- `1c2b5cf` — The forms of a name are decided as a group. A "people: forms of
  names" filter replaces the row-by-row "could be linked": one card per person,
  where the prime, the clones (by ticks), the best note and one gender for all
  are chosen. The shared note can be joined from the forms' notes or condensed
  into one by the main model (only names and notes are sent, not the book); a
  counter shows whether it fits the 120 characters the translator gets. A word
  from several full names (Deborah beside Deborah One and Deborah Two) appears
  in each group unticked.

- `443c62e` — The glossary editor has a "could be linked" filter that offers to
  link a form of a name to the full one: "Johnson" and "Ms Johnson" to "Maria
  Johnson". It offers only when, without forms of address (Ms, Dr…), one word is
  left and it appears in exactly one fuller name, so a shared surname ("Redman",
  Rex's and Candy's) is never guessed at. The Link button shows the note it will
  replace, and renaming a prime updates its clones' links. Across six books this
  offers from 1 to 52 links.

- `42a8878` — The glossary check watches the links between forms of a name: it
  marks a "= …" link that did not take effect (no such entry, several of them,
  or the target is a clone itself), and a clone translated differently from its
  prime — say "Redman → Редмен" beside "Rex Redman → Рекс Редман". The older
  nested-name check compared word stems and let that difference through. The
  glossary review no longer proposes merging linked entries, and a clone's
  gender is no longer compared, since it is not used.

- `06e2101` — Forms of one name can be linked: an entry whose note is only
  "= Maria Johnson" becomes a clone of that entry. A clone keeps its own
  translation and takes gender and description from the prime, and a chunk
  where several forms appear gives the translator one line about the person
  instead of two or three. The surname "Johnson" used to reach the translator
  with its own thin description ("участница событий") while the full one sat on
  "Maria Johnson". A link that leads nowhere is ignored.

- `3e1936f` — A reviewer's verdict written as text ("like": "1") or as true/false
  is understood. Such an answer used to leave a chunk unapproved however good its
  translation, with nothing in the log to say why.

- `6834984` — Character names are matched with their case. A name that is also
  an ordinary word used to fire on the word: in Crystal Society the narrator Face,
  with her dossier, was given to the translator on 112 fragments that only said
  "face". Now a glossary entry of type "name" is found only as written — with a
  leading "the" in either case, and in all capitals, still counting — while other
  terms match in any case as before. The same rule now serves the passport, the
  glossary review and the glossary editor's counts.

- `a89d6ae` — The Test button on the large-model card no longer fails with
  "timeout must be an integer" when the card uses a provider other than Google.
  The form's values reached the connection as text instead of numbers. Only the
  test was affected; the passes themselves always read the saved settings.

- `a5c0cfe` — The glossary review's instructions are shorter and clearer, with
  the same task and answer format: three sections (how the glossary works, what
  to look for, the rules), each thing to look for tied to the label the answer
  should use, and two rules the program already enforced — change only what
  needs changing, spell a new entry as the book does — now stated up front.

- `1cb5ddb` — The glossary review is told how entries reach the translator: by
  whole word, in any case, with no inflected forms or variant spellings. Without
  it the model kept proposing merges like "wards" into "ward" or "Mr Malka" into
  "Avram", which would take those spellings out of the translator's hints; 23
  were thrown out across four books. It is also told that only the first 120
  characters of a note reach the translator, not the whole note.

- `e4e0299` — The glossary review now grades the glossary: a score from 1 to 10
  and a sentence or two on why, shown above the findings in the glossary editor
  and on the monitor. Both the glossary review and the translation review also
  say which round they are — "#3" — since each new review replaces the last one's
  file. A review made before this shows no number.

**2026-09-23**

- `d13b954` — Internal: the whole-book token budget, the local timeout and the
  Google output limit no longer carry fallback values in the code that disagreed
  with `config.js` and could never apply.

- `a14fd7f` — A fresh install starts on Google, with defaults that can finish a
  book. The default provider used to be the local one, and the readiness card
  called a new install ready for a server that was not there; now it says the
  Google key is missing. The Google defaults move to `gemma-4-31b-it` — the free
  Gemini Flash models allow 20 requests a day, a book takes hundreds — at 4
  requests a minute, temperature 0.6, 32768 output tokens and a 10-minute
  timeout. Settings you have saved are not affected.

**2026-09-22**

- `b66d3be` — A preset stores the API key only if it was typed into the
  settings. A key from the `CUSTOM_API_KEY` environment variable no longer goes
  into the presets file, and applying a preset no longer freezes a copy of it
  over the variable.

- `0b05d87` — A settings preset holds the whole card: address, key, model,
  timeout, temperature and requests per minute, including fields left at their
  defaults. It used to store only fields changed at some point, so applying a
  preset could reset, say, the timeout to the default instead of the value the
  service had been set up with.

- `459e1b3` — Smarter retries. An error that merely mentions a number like 500
  ("max_tokens must be at most 500") is no longer taken for a server outage and
  retried for over a minute before the real error shows. And outages and rate
  limits now have separate retry budgets: two brief outages used to use up the
  retries a following rate limit needed.

- `16e5c0f` — The glossary, the review files, the exported book, an uploaded book
  and a cover are now written whole or not at all, like the project state
  already was: a crash mid-write no longer leaves half a file, and on Windows the
  write waits out a file briefly held open instead of failing with "EPERM".

- `349a045` — The "disputed" mark on a chunk describes its latest translation
  run. A disputed chunk is retried on every run, and one that simply fell short
  the next time kept the old mark and its old reason, claiming a conflict of
  rules that run had not found. It is now cleared in that case, and the chunk
  shows as an ordinary best effort.

- `9149f69` — A book with "=" in its file name is run as the project the
  interface shows. The command line cut every value at its second "=", so
  `Book=1.txt` was processed as a project called "Book" while the screen watched
  "Book=1".

- `0e4a3ab` — A model refusing to rework an already translated chunk no longer
  marks it untranslated. When the content filter refused a fix on review advice,
  the approved chunk was set to "blocked" and showed on the map as missing,
  though its text was still in the book — and a fix that never reached the text
  could mark the review's findings as done. Now the chunk keeps its status,
  text and history; only the refusal is recorded, that model leaves the chunk
  alone, and the queued advice waits for another model. The chunk's tooltip on
  the map says so.

- `799844f` — Cyrillic in the live log no longer turns into "�". Output arrived
  in pieces that could end in the middle of a two-byte letter, and each piece was
  decoded on its own.

- `57f1905` — Resetting or approving a chunk by hand clears its "disputed" mark
  and the review advice queued on it. A reset used to leave both behind: the map
  showed an untranslated chunk as disputed, and the next run judged a fresh draft
  against advice about the deleted text. Approval left them too, so queued advice
  sent the next run to rework a text you had just accepted. The reset
  confirmation now says when queued advice will be deleted with it.

- `bf89d65` — Cloning a project for another language works again. Since projects
  moved into folders of their own, the clone's folder was never created and every
  clone failed with "ENOENT". The clone also used to copy only three fields of
  each chunk and lost the token counts — so whole-book size checks had to recount
  the book — and the record of which model had refused a chunk at extraction. It
  now keeps everything except the translation.

- `4c3f573` — Exporting a book whose name ends in its language suffix no longer
  writes the translation over it. The rule that names a clone's export
  `book_de.txt` instead of `book_de_de.txt` applied to any name ending in
  `_<suffix>`, so `Foo_rus.txt` translated with the suffix "rus" was exported to
  `Foo_rus.txt` — its own source. It now applies only to clones; `Foo_rus`
  exports to `Foo_rus_rus.txt`. If a book of yours was named that way, its file
  in `txt/` may already hold the translation; the original text is still in the
  project.

- `94e6d75` — Deleting a project removes its exported files whatever the
  language, and never the book itself. The file names depend on the language
  suffix, which was looked up after the project was already gone, so the lookup
  fell back to "rus": `book_eng.txt`, or a clone's `book_de.txt` and `.fb2`,
  stayed behind in `txt/`. The same fallback meant that for a book named like
  `Foo_rus.txt` the "export" was the source, and deleting the project deleted the
  book. The source is now never touched.

- `c19f2ab` — A refused Google call is sent once, not seven times. The Google
  client kept LangChain's default of six retries of its own, so every 429 and
  server error was repeated inside it before the program's own retry logic saw
  anything — and a whole-book prompt too large for the free tier's per-minute
  input quota, which the program deliberately gives up on at once, went out seven
  times and used seven of twenty daily requests. The timeout in the Google
  settings now works as well; before, it was never passed to the request.

- `0dd6034` — The server answers only its own interface. Listening on 127.0.0.1
  kept other computers out but not other websites: any page open in the same
  browser could reset the settings — deleting every saved API key — or stop,
  reset and delete projects, and a site that re-pointed its own domain at
  127.0.0.1 could make the settings test send the saved key to an address of its
  choosing. Requests now have to come from `127.0.0.1` or `localhost` on the
  server's own port. The interface is opened there anyway, so nothing changes
  for it.

**2026-09-15**

- `ef8b377` — Saving waits out a Windows file lock instead of crashing the run.
  Windows will not replace a file someone holds open, and a freshly written file
  nearly always has someone: Defender, a sync client, our own server re-reading
  `state.json` for the map. A translation writes its state twice at the end, and
  a finished run died with "EPERM: operation not permitted, rename". The rename
  is now retried for up to two seconds — for the state, the passport, the
  glossary, the settings and the presets — and if the file is never let go, the
  error says what usually holds it and that the new content is beside it in the
  `.tmp`.

**2026-09-13**

- `8ad4cb2` — Links in the help go where they point: to another article inside
  the program, to any other file in the repository on GitHub. The beginner's
  walkthrough linked to the README and got "Cannot GET" from the program's own
  address. The sentence itself is fixed too: instead of a "Custom" group and the
  README it now points at the Providers section of the settings help.
- `73ab0f6` — The map's legend is grouped by step — Extraction, Translation,
  Assess translation — each in a frame of its own. As one line it put "refused by
  filter" (the cell's colour, refused during Translation) beside "refused by the
  content filter" (a corner, refused during Extraction), and the two were taken
  for each other. The yellow "disputed" corner had been drawn on the map since
  August with no legend entry; it has one now. The monitor's help is rewritten
  the same way, with three errors gone: a "flag" that is a corner, the violet
  frame and violet corner described as one mark, and the "never got here" corner
  left out.

**2026-09-12**

- `ef4ec2d` — An empty answer now says why it is empty: the reason was in the
  response all along (`finish_reason`), but langchain does not hand it to the
  caller, so a content filter's refusal on the OpenAI-compatible path looked
  like an empty string. That path now has the diagnostic layer the Google client
  has had: the reason and the token counts in the log, and a filter's refusal
  marks the chunk at once instead of spending three doomed attempts, and three
  more on the next run. The translation loop and the whole-book calls get the
  same for free.
- `62527e5` — The two panes of a chunk scroll together: a checkbox in the
  toolbar, on by default. In proportion rather than by line — a translation is
  longer than its original, so only the fraction scrolled means the same thing
  on both sides. It goes away with the original pane, and arriving on a
  finding's quote now opens both panes at the quote.
- `c327156` — The program says when a newer build exists: once a day it asks
  GitHub for the date at the top of the repository and compares it with its own,
  which an archive knows from the stamp inside it. "Update available" lights up
  in the footer, and a bar above the changelog carries the two dates and two
  links: what is in it, and how to install it. Silent when there is nothing to
  say — no network, a working tree with edits, or the check cleared in
  Settings → The program.

**2026-09-11**

- `4577ecb` — Every entry sits under the date its commit was made: a new line
  went to the top of the file, and the top of the file was whatever date group
  happened to be there, so a section headed 28.08 opened with a 24.08 heading
  over work from a fortnight later. All 114 entries are regrouped, and
  `npm run changelog` now checks the dates and names every mismatch.
- `c16132b` — A program unpacked from a ZIP knows its own fingerprint: GitHub's
  archive is made by `git archive`, which substitutes the hash into a file. The
  footer used to carry the version alone, and every fingerprint in the changelog
  was dead text there — they link now, because "git denies this commit" and
  "there is no git to ask" are different answers.
- `bd085e8` — The queue of advice is no longer invisible: while advice sits on a
  chunk its finding stays visible and can be taken back, and a "Queued for
  fixing" block above the review lists the chunks — it works without a review
  file too, since advice outlives one. Also, the history's "what changed" stopped
  working every other time: its handler was added on each visit, and the second
  copy closed what the first had opened.
- `38540bb` — The other-service card remembers services by name: a preset
  dropdown, "save as" and "delete", so an address, a key and a model name need
  not live in a text file beside the program. Groq is also gone from what a
  person reads and types — `--model=custom` and `CUSTOM_API_KEY`, with the old
  names still accepted — and the cards no longer print the store's id beside
  their names.
- `b5485e0` — The beginner's walkthrough now reaches a finished book — the
  translation review, working through findings, building the FB2, and how to
  update — and lives inside the program as the first help article, in both
  languages. The help renderer learned ordered lists, quotes, code blocks and
  rules.
- `9c585d3` — A message waits to be read: thirty seconds for a notice, a minute
  for an error or an undo offer, instead of four seconds for everything. Each
  carries a close button, hovering stops the clock, and five stay on screen.
- `d428317` — A refused answer is diagnosed rather than quoted, and it stays on
  screen: a panel under the paste box that can be selected and copied, carrying
  the line and column in your own text and the line itself. For the commonest
  break — a paragraph the model left without a field name — it says what to do,
  because there the parser points one line below the guilty one.
- `80ed2ff` — The monitor recommends the right step, and the button says which
  step it will run. Accepted advice went uncounted: with every chunk translated
  the line said "assemble the book" at exactly the moment the answer was "run
  Translation". The button now carries the step's name and follows the
  recommendation until a step is picked by hand.
- `9bc7f63` — The steps are called by their names, not by numbers: "Stage 2" was
  left over from when there were two of them, and the roadmap has had seven named
  steps for a long time. The interface, the guide and the log say Extraction and
  Translation; the command line gained `--stage=extract` and `--stage=translate`,
  with the digits still accepted.
- `33e573e` — A dismissed finding can be taken back: a folded "Dismissed
  findings" block at the end of the review, each row with its own button.
  Dismissing used to be the one decision with no way out but editing the file.

**2026-09-06**

- `23de3da` — An annotation for the book on the Book screen: what the book is
  about, which a reader app shows under the cover and there was nowhere to type.
  Every line becomes a paragraph; the prozetta and model lines stay below it.
- `9107982` — A deleted project's `.bak` copy goes to `projects/` instead of the
  repository root, which was the last thing writing there.
- `707fdcb` — A multi-word term split across a line break counted as absent: wrong
  in the glossary's occurrence column, and worse in the cheat sheet, where the
  translator never received it. Hard-wrapped books were affected throughout.

**2026-08-29**

- `65b7831` — `start.bat` had LF line endings, so cmd.exe executed the tails of
  its own lines — the four "is not recognized" errors Windows users saw on every
  launch. `.gitattributes` now hands out CRLF on every checkout.

**2026-08-28**

- `b8126a9` — The README is written around the interface now, with the command
  line in a section of its own: eight screens described and linked to their help
  articles, and all seven pipeline steps instead of the two it still claimed.

## 1.1.0 — 2026-08-28

**2026-08-28**

- `9010fbb` — Help for every screen, not just the monitor: eight articles in both
  languages, a **? Help** button on each screen, and an index at `#/help`.
- `688ca69` — A help article for the monitor — what every part of the screen is,
  what it is for, and what to do in the usual cases — behind a **? Help** button
  and in `docs/MONITOR.en.md`.
- `0878c54` — Editing a chunk by hand works again: a refactor had deleted the PUT
  handler and nothing noticed. `npm run routes` now checks every call the
  interface makes against the routes the server registers.
- `8ca332d` — The monitor's folded sections read as sections: their own surface, a
  border, a heading in the text colour and a chevron that turns.
- `865815b` — A chunk's history shows why each step happened: the advice a fix was
  given, the words a replace exchanged, what an undo undid.
- `1c47610` — Replacing with an empty box now needs an "allow an empty
  replacement" tick, which clears when the search panel closes.
- `54f5708` — The history filters by kind of change — buttons with counts that add
  up rather than replace one another, kept in the URL.
- `7ef9682` — An edit history for the whole book, beside the glossary and the
  passport: every change with its time, chunk and kind, a word-level diff on
  opening a row, and an undo that is itself recorded and can be undone.

**2026-08-27**

- `7fb6190` — Replace, beside the search: all at once or one hit at a time, in
  translations only, with an Undo offered in the toast that puts every touched
  chunk back.
- `2b0643a` — Cross-chunk search in the editor (Ctrl+Shift+F): translation,
  original or both, whole words or not, and clicking a hit opens that chunk with
  the match selected — the search surviving the jump.

**2026-08-26**

- `6f7de59` — A finding's chunk button now opens the chunk with the quote
  selected in the editable text, and the chunk page lists what the review said
  about it, each finding able to show its own quote.
- `51d2d4b` — Multi-round fixing holds up past the first round: a fix no longer
  closes findings from reviews that came after it, so a defect that survives its
  fix stays visible, and a dispute is cleared when the chunk is later approved.
- `b33eb29` — A chunk whose advice fix was never approved could fall back to its
  pre-review translation, restoring the defect while the finding still counted as
  handled. The best-of-history scan now stops at the last advice fix.

**2026-08-24**

- `f04762b` — The passport page can build a passport when there is none. It used
  to send you to the monitor at exactly the moment it could have helped: the card
  that builds one sat three lines below an early return.
- `849880e` — The two ways to make a whole-book call are a block of their own on
  the glossary and passport pages: what the call is, the API button, and the
  manual route below a rule. They used to be a toolbar button and a fold at the
  bottom of the page — and on the passport, no API button at all.
- `85d9098` — Merges that would cost the book are retired from reviews already on
  disk, not only refused in new ones — eight of Morphotrophic's fourteen open
  findings went without a fresh call. Not only plurals: `Miss Moss → Ada` would
  have stripped the honorific from every passage that uses it alone.
- `f00360b` — A merge that would tidy the glossary and cost the book is refused.
  The review proposed folding plurals into singulars; entries are matched as
  whole words, so "Flourisher" never matches "Flourishers" and deleting the
  plural would have stripped the note from 72 of Morphotrophic's 169 chunks for
  `cytes` alone. An article-prefixed duplicate passes the same test, because
  there the shorter entry does reach.
- `ba6cb17` — The book's name is a link in the glossary trail again. Four pages
  made it one and this one did not, so the way back was the browser's button.

**2026-08-23**

- `292eb91` — Running a whole-book stage by hand is a choice on the screen, not a
  consequence of a token count. A subscription to a frontier model is common and
  an API key is not, so for many people the manual route is the only door — it
  now sits beside Start for the three stages that have one, and builds the
  prompt when pressed.
- `ca803c8` — A whole-book stage has one door. Start checks the size first: under
  the budget it runs through the API, over it the job is never spawned and the
  box for carrying that prompt elsewhere opens with the numbers in it. Chunks
  carry their own translation token counts now, so the check costs 1.2 seconds
  instead of 20.
- `d46a2fa` — Keys built at run time all have one shape now: a prefix ending in a
  dot. Four used an underscore, which forced the checker to accept either — a
  rule loose enough to keep a dead key alive behind a live prefix, which is what
  the checker is for.
- `8c5fc97` — `npm run i18n` checks the interface dictionary: both languages in
  step, nothing named that is missing, nothing present that nobody asks for. The
  last question had never been asked, and 18 of the 468 keys belonged to screens
  that no longer exist.
- `0d3d260` — The log no longer goes blank when a stage has almost nothing to
  say. Starting one wiped the pane expecting the new run to refill it; export
  prints five lines and takes half a second to start, so the pane sat empty and
  the previous run was gone. A rule separates runs instead. And /job stopped
  answering a just-started job with five hundred lines of an earlier one.
- `ef27516` — The pipeline says where you are: the running stage pulses in it
  rather than in a status line beside it. Optional steps take a dashed ring, so
  seven circles stop reading as seven obligations. The export step gained a real
  state — the file on disk and whether the translation has moved since — instead
  of being permanently unfinished. And "Reset to stage 1" became "Reset the
  translation", which is both plainer and, since the deny-list fix, true.
- `eeecce5` — The chunk map stopped spending its ink on what every chunk has in
  common. The "terms extracted" corner fired on 96% of cells and 85% showed a
  score of exactly 10, so a finished book was a field of identical squares and
  the four chunks that scored 9.0 hid in it. The corner is inverted to mark
  chunks with no terms; the score and its tint appear only below 10.
- `3d8b8a1` — Nothing on the chunk map said it could be clicked. The cells have
  always been links, with no hover and no focus ring — a grid of coloured squares
  reads as a status board. They lift under the pointer now, and a line says what
  a click is for.
- `b32c025` — The passport and the glossary review can be carried to a web console
  by hand as well. Morphotrophic's passport needs 159,522 tokens and its glossary
  review 167,850, against a ceiling near 168,000 — both fit today by a few
  thousand, and a longer book would not. All three whole-book stages are now in
  two halves sharing one table, rather than three copies of "hand this over,
  take that back".
- `08049cf` — A glossary finding reaches the book. Fixing an entry changes nothing
  already translated, so the finding now offers to queue the chunks that use the
  term — with the count on the button, since one of Morphotrophic's sits in 21
  of its 169. "Done" sits beside "Dismiss" for everything that has no other way
  to close.
- `1dcdfbf` — Findings acted on are recorded apart from findings called wrong: the
  dismissal list is evidence about how far the review can be trusted, and folding
  the two together spoils it. Glossary findings name the entry they are about,
  checked against the glossary. The grouping learned to strip a leading article
  and to compare translations as written — which is how "exchange" → «обмен»
  beside "the exchange" → «Обмен» had been hiding, and Scavenger/The Scavenger →
  «падальщик»/«Падальщица» with it.
- `205e9f4` — A finding that had been fixed stopped coming back as undecided. It
  left the list when its quoted text vanished, and a typographic fix changes the
  marks around the quoted words rather than the words — so chunk 51 was
  corrected, approved, and reappeared untouched. A fix now records which
  findings it was made for.
- `d35c82b` — On a second attempt the fixer no longer loses the advice it is
  meant to satisfy. Only the first fix received it; a retry was prompted by the
  reviewer's objection and got that alone, working from a paraphrase of the
  requirement while the reviewer judged against the requirement.
- `84ed857` — Chunks already corrected on advice are marked on the map with a
  violet bottom-left corner — forty of Morphotrophic's, which until now looked
  like the text the reviewer had read. Both bottom corners became real elements
  in the process: the disputed one shared ::after with "terms extracted" and was
  deleting it.
- `e9c0136` — An accepted finding now looks accepted. It stays in the list until
  the fix is made, so thirteen queued ones were indistinguishable from eight
  undecided; they are marked, dimmed, and their button takes them back out. The
  list is ordered by chunk, undecided first within each.
- `f5bb704` — The score and the summary of a review were being thrown away. With
  no ```json fence, the parser looked for an array before an object, so in
  {"score": …, "findings": [ … ]} it matched the findings and discarded what
  wrapped them. It takes the outermost structure now, keeps the reply as it
  arrived, and accepts a verdict written as prose beside the JSON.
- `81460ab` — The glossary can be sorted alphabetically, by original or by
  translation. Display only — the file keeps its own order, and an edit lands on
  the entry it was made on whatever the view is doing.
- `196f3fe` — The glossary editor gained the grouping its own warning had been
  promising: forms of one word brought together, widest disagreement first,
  members shaded as a block. The groups had been computed only for the dialog's
  count, so the sentence "the list opens in the glossary editor" pointed at
  nothing.
- `a471028` — A chunk the content filter refused mid-fix was painted green: the
  score tint is an inline background and beats the status class, and the chunk
  still carried the 10 it earned before anyone objected to it. The status colour
  wins now.
- `7974d28` — The chunk map shows which chunks are waiting for a fix. Thirty-five of
  Morphotrophic's had advice queued and looked exactly like the hundred and
  thirty with nothing outstanding. Marked with an inset ring in a colour of its
  own — the four status colours all mean something else, and most of these
  chunks are green.
- `777fce2` — A chunk being corrected on advice is no longer rewritten from nothing.
  The checker was told to answer an unmet requirement with like=0, which is the
  loop's signal for "write it again": chunk 27 of Morphotrophic scored 9, was
  called excellent in the same breath, and was redrafted whole because one word
  came out «сухо» instead of «коротко». Under advice the loop now fixes whatever
  flags come back, and the prompt stops prescribing them.

**2026-08-22**

- `94035a8` — What the first real review runs exposed. A quote can straddle a chunk
  boundary the reviewer never saw — the translation-only prompt is seamless — so
  one found in no single chunk is now located on the joined text. And scope is
  the model's hint rather than its verdict: the bilingual run filed four findings
  under "glossary" whose own wording said the glossary was right and the text
  disobeyed. Anything carrying advice can now be queued on its chunk.
- `6489ad9` — The whole-book prompt can be carried to a console with a bigger window
  by hand: the monitor builds it, hands it over, and takes the answer back
  through exactly the checks an API answer gets. Morphotrophic needs 195,472
  tokens and the free tier refuses about 168,000, so it could not be reviewed at
  all. With a million-token window the original fits too — 355,795 bilingually —
  and the review can then find meaning turned inside out, not only clumsy
  Russian.
- `9745396` — Two of the three whole-book guards were estimating tokens by dividing
  characters by four — 8.6% high on Morphotrophic, harmless against a threshold
  of 250,000 and not against one near the real ceiling. They count now, closely
  enough to set the bar by: the glossary review estimates 167,850 against the
  167,852 the API charged. The budget settles at 170,000.
- `1fe3e97` — The whole-book budget was guarding against the wrong quota. 250,000 is
  the documented per-minute total; what refuses these calls is a lower one over
  input alone. The log brackets it: 167,852 tokens went through, ~195,000 was
  refused four times over eight minutes. The budget is now 165,000, counts the
  instructions it used to leave out, and a 429 on that quota is no longer
  retried — a request larger than the window fails the same however long it
  waits.
- `c9bba51` — The translation review is now shown the passport. It was being asked to
  send findings to a passport it had never seen — and whether a drifting register
  belongs to the passport or to the chunk depends entirely on whether a register
  was ever set. The point-of-view map stays out: it is written in chunk indices
  the reviewer cannot resolve. The rest costs 651 tokens in a 193,400-token
  prompt.
- `7a097ac` — "Assess translation" on the monitor: one call reads the whole finished
  text and reports what a chunk-by-chunk reviewer cannot see — calques, a joke
  gone flat, a voice that drifts. Each finding quotes the translation and the
  code works out which chunk that is, because asked by hand this same review was
  right about all fifteen problems and wrong about where they were. Accepted
  advice goes into the fix prompt and into the checker's, so the pass that
  approves everything can judge the one thing the fix was for.
- `0db9610` — Resetting a project to its post-Stage-1 state no longer drops everything
  the chunk had gained since the tool was written. It rebuilt each chunk from
  three named fields, so Morphotrophic's 169 chunks lost their token counts and
  the whole-book budget guards fell back to counting characters. Now a deny-list
  of what Stage 2 writes, shared with the GUI's reset button, which carried the
  same list and the same defect.
- `c1d938a` — The passport says whether the book names its author or the model merely
  recognised it. Morphotrophic carries a copyright line and checks out; Powrot
  names nobody in 42,656 characters and the answer came from recognition. Both
  may be right, only one is verifiable, and until now they looked identical.
- `b18abf5` — The passport records the author and their gender. Morphotrophic's
  afterword has Greg Egan writing of himself in feminine forms: in a novel the
  narrator owns "I" on every page, and nothing told the translator that the
  matter around the story is the one place where the author does. The
  instruction is fenced to those places — unfenced it would put the author's
  gender on a narrator of the opposite one.
- `9e8f56b` — The style block stopped claiming the book was already set that way. It
  said so when the marker was measured from the translation; settled ahead of
  translation, the claim is false on the first chunk, and the sample beside it
  was never in any book.
- `d15c9cc` — The passport prompt now actually asks about direct speech. The field
  reached the model in the example JSON alone, the only one with no matching
  instruction, while the prompt's opening tells the model to trust the text —
  which is the wrong instruction for the one question that must not be answered
  from the book.
- `68024c1` — The dialogue marker became a norm of the target language, settled before
  translation, instead of something read off the finished text. Measuring makes
  the majority right by definition, so a badly translated book would teach the
  passport its own mistake. Counting now answers only whether the text keeps to
  the norm — and against a norm the book does not follow it reports 17% and 108
  chunks where it used to report 83% and 27.
- `2fe4aeb` — The passport gained how direct speech is set, and the glossary is checked
  for answering one question twice. The marker was seeded by counting the
  translation, which the next commit undoes; the counting itself stays, because
  no table here lists the dash that Russian and Spanish set dialogue with. The
  glossary check ranks groups by how unlike their translations are and leaves
  the verdict to a person: guessing at the morphology of an unknown language is
  how a warning turns into noise.

**2026-08-20**

- `e699ce0` — A chunk the content filter refuses no longer takes the whole book down
  with it. Stage 2 skips it, records which model refused, and carries on;
  another model picks it up on the next run, the same one does not waste a call
  on it. Measured on Morphotrophic, six consecutive runs had died on the same
  two chunks. Stage 1 also stopped spending its full retry budget on a refusal
  that cannot change.
- `6c4635d` — Rebuilding a passport no longer takes back hand corrections silently: an
  edited passport is copied aside first, and the editor asks before spending the
  call.
- `ad7fcb2` — The roadmap now recommends the passport: it was the fourth of six steps
  and the recommendation did not know it, taking a new project straight from
  extraction to translation. Starting Stage 2 without one now asks first.
- `3efd3e5` — Re-splitting on point-of-view boundaries carries extracted terms onto
  the new chunks instead of discarding them. A term is pinned by locating its
  own text inside the chunk it was recorded against; one that is not found goes
  to every overlapping chunk rather than being lost. The splitter also stopped
  appending a newline the book never had — the offsets depend on it.
- `3d054dc` — The passport stage no longer discards its own token spend: it wrote the
  passport to its own file and never saved the project state, so the call
  reached the run report and vanished from the statistics.

**2026-08-18**

- `0b8f31a` — Project working files moved out of the root into `projects/<book>/`,
  one folder per book. Paths are resolved in one place, deleting a project is
  removing a directory, and .gitignore is one line instead of six patterns.
  `npm run migrate` moves an existing installation.
- `ce3253f` — One direction for the whole file: newest first, in the sections and in
  the entries inside them.
- `683c5b3` — The changelog became a list of commits, one line each, and `npm run
  changelog` checks that every commit has a line, every link resolves, and the
  order holds.
- `7ca87e0` — Every changelog entry is tied to its commit, and the fingerprint
  became a link.
- `16ec5f1` — Both roles — main and large model — are asked the same way: a card
  with a provider dropdown, above the provider cards with their tests and
  highlighting.
- `ba4696b` — Pipeline settings are grouped by question, and fields say when a
  change bites: new books only, or from the next run.
- `3e1cf3f` — A Simple view with fourteen fields and a readiness panel answering
  “can I translate a book yet”.
- `6074a7f` — All 41 settings fields are named in plain language and explained in
  a sentence. The label used to be the config key, and half the fields had no
  explanation at all.
- `39a22e3` — An explicit switch for the large model and a settings section of its
  own, with an OpenAI-compatible slot, a Test button, and connection failures
  explained in words.
- `94199ec` — Dossiers reach the prompt whole: 600 tokens instead of 500
  characters. The old limit truncated every cast dossier, not merely the long
  ones.
- `bbb6f04` — The footer is aligned, and passport dossiers show in full.

**2026-08-17**

- `ccee337` — The changelog in Russian and English, following the interface
  language.
- `a368e68` — The running version and commit in the footer of every page, plus
  this file.
- `0056ced` — The glossary review runs from the editor. The button is blocked
  while findings are outstanding, edits are unsaved, or the call would not fit
  the budget.
- `98c07d6` — Glossary notes wrap to their full height instead of a single-line
  field hiding two thirds of a dossier.
- `bdfab34` — Findings are matched to entries by text rather than row number, and
  rejections are remembered. Deleting one row no longer discards the review of
  the others.
- `691f5de` — Findings that failed verification are kept verbatim with the check
  each failed. Nothing reads them — they are there so that how far they can be
  trusted becomes answerable from accumulated runs.
- `d308eb4` — Glossary review by the book model: one call carrying the whole book
  and the whole glossary. Every finding must quote the book — an unverifiable
  one is dropped. Nothing is applied automatically.
- `e7a7dd7` — The language profile is derived once per text rather than once per
  glossary entry. Opening a large glossary: 8.9 s → 0.9 s.
- `275f25e` — Entries shorter than four characters are no longer flagged. The rule
  made sense under substring matching and now buried findings under the book's
  main characters: flagged rows 56 → 16.
- `2f3f833` — The book passport became visible and editable in the GUI, with the
  point-of-view map drawn as a strip.
- `366797c` — Character gender and notes now ride in the cheat sheet, with a guard
  against entries that contradict themselves.
- `be8a795` — Glossary findings refresh on save instead of requiring F5.
- `2e9881f` — “Untranslated” is separated from real defects: leaving Latin is a
  transliteration decision, not a mistake, and those entries outnumber the
  defects.
- `50fdc40` — Nested names are flagged only when the shared part is spelled two
  ways. Nesting itself is normal: a book says both “Roger Coolidge” and
  “Coolidge”.
- `d07fa62` — Hygiene findings appear in the glossary editor, where they can be
  acted on, rather than only in a console report.
- `280ed36` — Glossary hygiene no longer overwrites an existing backup — a
  799-entry original was lost to that once.
- `b1dc19c` — An unknown language is learned from the book model and validated
  against the text by eight checks before it is believed. Failing them, it stays
  honestly unsupported.
- `50325a0` — The language is identified, not just the script. Polish read as
  English: `\b(i|me|my)\b` matched the Polish word for “and” 123 times. Russian
  pronoun tables also stopped counting zero — JavaScript's `\b` is defined over
  ASCII.

**2026-08-16**

- `93c9446` — The text is re-split on point-of-view boundaries, and the splitter
  drift that added a newline per chunk is fixed.
- `20c1c85` — Document kind: in fiction “you” is the character, in non-fiction the
  reader. Measured on a real manual: avoiding gendered forms would have been
  worse than the human translation.
- `70ae106` — Point-of-view boundaries given by the model as verbatim quotes, as a
  fallback when anchors find nothing. The code locates each quote itself: 36 of
  36, median error 3 characters.
- `3fe7d9a` — A short-lived provider outage is waited out instead of aborting the
  stage.
- `61fc6b7` — The reader's form of address is a bare pronoun; explanations the
  model packed into that field are kept separately.
- `0ceee70` — The dispute flag is visible in the GUI: a chunk the translator and
  reviewer never agreed on is marked.
- `49836c2` — Dossiers of cast members named in a chunk go into the translator's
  prompt, with a pointer to pick the form of address from the relationships in
  them — instead of a pair registry.
- `1e89434` — Tense authority is the original, phrase by phrase, not the passport
  label. All three tense complaints in one run were false, one of them resting
  on a quote the reviewer had altered.
- `e85704c` — The scope of <style> narrowed to the author's narration, and the
  translator/reviewer deadlock broken: a repeated complaint is detected and
  redrafts are capped.
- `0a23143` — Passport decisions are injected into the translate, check and fix
  prompts as <style>. A project without a passport gets byte-identical prompts
  to before.
- `5bba425` — The book passport: one call gives the point-of-view cast and their
  dossiers, while the map itself is computed from names in quoted speech plus
  chapter rotation — 99.4% against 66% for asking a model per segment.
- `c6640a9` — Language profiles keyed by script — the deterministic layer works
  beyond English.
- `f2eb1fc` — A separate client profile for whole-book calls: its own provider,
  which does not follow the model chosen for chunk work.
- `cdba158` — Glossary matching precision and layout fidelity. Terms match on word
  boundaries — 46.5% of cheat-sheet noise gone; the translator is told not to
  re-lay-out paragraphs — exact matches went from 2 of 12 to 10 of 12; a reply
  without the expected tag is retried rather than used; text is split on chapter
  boundaries.

## 1.0.0 — 2026-07-24

First public release.

- Four-stage pipeline: term extraction, glossary consolidation, translate/check/
  fix loop, export.
- Providers: local (llama.cpp), Google, Groq; per-role model settings and a
  model picker for Google with quota handling.
- Web GUI: project dashboard, pipeline roadmap, run monitor with live log,
  glossary editor, settings, token statistics.
- Translation into any target language, with two full sets of prompts.
- Book upload through the interface, project cloning for another language.
- FB2 and plain-text export with chapter detection, metadata and cover.
- Content-filter handling: blocked chunks are diagnosed, skipped, and retried
  with another model.
- Bilingual interface (Russian, English).
