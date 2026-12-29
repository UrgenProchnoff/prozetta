# Monitor: a book's main screen

The monitor shows a book whole: where it stands, what to do next and what the
program is doing now. All work on the translation is started from here.

Top to bottom:

- the **status line**: the mode, the language, the number of chunks and what is
  running;
- the **phase map**: the book's way from a file to a finished text;
- the **card of the chosen phase**: what to do next and the button that does it;
- the **chunk map**, and the **log** on the right.

## Two modes

A book is translated **chunk by chunk** or **in a chat**.

- **Chunk by chunk**, the main model translates each chunk by API, with a hint
  from the glossary. A free Google key is enough.
- **In a chat**, a large model holds the whole book in one chat: through a CLI agent, by
  API, or by hand in a web console such as Google AI Studio. The translation is
  more even. See [the article on translating in a chat](CHAT.en.md).

The mode is picked when the project is created. If the program finds the agent, "In a
chat" is ticked to begin with, otherwise "Chunk by chunk". Later the status line
switches it at any time: both write the same chunks, glossary and passport.

The chunks are cut to suit the mode: in a chat they are several times larger.
While nothing is translated, switching modes offers to cut the book again. Once
translation has started, the chunks stay as they are.

## Phases

One phase map for both modes:

**Project → Glossary and passport → Translation → Assess translation → Fixes → Export**

A circle is solid if the phase is done and dashed if it can be skipped. A star
marks the phase the program recommends next. Under the name, how the phase
stands: `169/169`, `terms: 269`, `10 finding(s), score 7`.

Clicking a phase opens its card. Until you choose one yourself, the recommended
phase is open, and the card follows the recommendation. Once you do something in
a card, it stays open wherever the recommendation goes. 
The program recommends deciding what waits for a decision first, then going on:

- before translation, the glossary's findings and the passport's notes: until
  accepted, they do not reach the translator;
- after the translation's assessment, its findings, and only then Fixes.

When everything is translated, the advice to assemble the text comes with a way
to the assessment, if there has not been one.

## The phase card

Every phase has one card, laid out the same way:

- a **"Next: …"** line — what the program recommends. If it is about another
  phase, a button beside it goes there;
- the phase's options and content;
- the **main button**, and **Stop** while the phase runs. When the main button
  is unavailable, the reason is beside it: a key missing in the settings, another
  phase running, nothing left to translate;
- the **⋯** menu at the top right, for what is needed rarely or undoes
  something: "Reset the translation", "Cut again".

An error starting something is shown in the card itself and stays until it is
closed or the action is tried again.

### Project

Before the project exists: the mode, the target language, the file suffix
(`Book_rus.txt`) and, in a chat, the chunk size. **Create the project** cuts the
book into chunks; no model is called. The language and the suffix cannot be changed later. After: how many chunks, of what size, and
the language.

### Glossary and passport

The steps of this phase are rows, each with its state and a button:

- **Extracting names and terms** (chunk by chunk): the main model reads the book
  chunk by chunk. In a chat, **preparation in a chat** stands in its place: the
  model reads the whole book and makes the glossary and the passport at once.
- **Check the names and terms** — open the glossary and proofread it. This is the
  most useful thing to do by hand.
- **Glossary assessment** — optional. The large model reads the book and the
  glossary and says what is wrong in it. Its findings are decided in the glossary.
- **Passport notes** — shown while some are undecided.
- **Book passport** — chunk by chunk. It can be skipped, but the program recommends it. Whole-book decisions: who
  narrates, formal or informal address, the characters' gender. Without it every
  chunk decides these again.
- **Narrator map** — shown when there are several narrators and no map. It is
  made on the Passport tab.

A large model's steps go the way the tabs above them say (see "How requests
reach the large model" below).

### Translation

Chunk by chunk: how much is translated and which model translates. **Translate**
translates only chunks not translated yet; an interrupted run carries on where it
stopped. In a chat this is turns: several chunks at a time, with everything
translated before them held in the chat.

If a translation into a Cyrillic language has a Latin-script word left in the middle
of a phrase, the card names the word and its chunk. Sometimes it is meant: Latin, for
instance. A word the glossary itself keeps in Latin script is not listed, and one you
have corrected goes by itself.

### Assess translation

One request for the whole book: the large model reads the finished translation
and finds what cannot be seen from inside a chunk. Its verdict and findings are
here.

A book can be assessed earlier too. At a third of the way the monitor offers it: the
model looks in the start for what will come up again, and the notes and glossary
edits you accept help the rest of the book. After such an assessment decide the
findings first, then the notes and the glossary edits, and carry on translating. It
cannot find rules the start has not reached, so at the end the monitor offers to
assess the whole book.

Each finding is **a decision, not a notification**:

- **Accept** — its advice is queued on its chunk, and the cell gets a violet
  frame. Fixes apply it.
- **Dismiss** — the finding is wrong.
- **Done** — you fixed it yourself.
- **Move to the glossary** or **Move to the passport** — the edit goes there, and
  the page opens on it: it is decided there.
- The button with the chunk's number opens it right at the quote.

Dismissed and done findings sit in the folded **"Decided findings"** list, each
with **Restore**. The numbers on the book's tabs say how many findings wait for a
decision on the monitor, in the glossary and in the passport.

The list is in book order; a number like `3/56` is the finding's place in the
model's list, worst first. A finding leaves by itself once the text it
complained about is gone. Dismissed and done survive a new assessment.

The next assessment knows which glossary entries are "checked" and which findings
about the glossary and the passport you dismissed, and should not argue with them
again. A finding dismissed on a chunk is about that place only: a repeat there closes
by itself, the same thing elsewhere can still be found. Under the verdict you see how much of each assessment was dismissed. Once more is dismissed
than acted on, the monitor says another assessment is unlikely to bring much.
Earlier assessments, with the decisions made on them, are kept in the project's
folder, in `reviews/`.

### Fixes

The queue of edits — everything the next run will correct, each with
**Remove**. Below it, **"Your own correction"**: an instruction you write yourself.

- **What to fix** — required.
- **A quote** — the phrase of the translation it is about.
- **Chunks** — by number (`3, 7-12, 40`), by a search of the translation or the
  original, or both.

"Show chunks" shows where the correction will land. Only translated chunks can be
corrected.

**Fix** corrects only the queued chunks: along the advice, not by translating
them again. In a chat the edits go as fix turns.

### Export

Assembles the chunks into a text file and offers it for download. "Out of date"
means the translation changed after it was assembled. FB2 with a cover and
contents is assembled on the Book tab.

## How requests reach the large model

Whole-book requests — the glossary assessment, the passport, the translation
assessment — and the whole of a translation in a chat go the way the card's tabs
say:

- **"By hand"** — the program builds the request, you carry it to a web console
  such as Google AI Studio, which has a million-token window, and paste the
  answer back. It goes through the same checks as an answer by API. A refused
  answer leaves its reasons under it: the line, the column and the line itself.
- **"CLI agent"** — the program sends the request through agy or claude, on
  its subscription.
- **"API"** — the program sends the request to a provider with a key.

The choice belongs to the book and holds on all its screens. By API a request is
often stopped by a per-minute quota on input tokens rather than by the model's
window: the card then says so in numbers.

The **original** can go along with the translation: the "With the original" box on the
"Assess translation" card, on any tab. It takes twice the tokens, both sizes are
written beside it, and errors of meaning are found too. For the start of a book the
box is ticked already, for a whole book it is not; your choice is kept separately for
the start and for the whole. If the request does not fit, the program sends nothing
and says the size and the limit.

## Token usage and the log

**Token usage** — what was spent in this run and over the project's life, by
kind of request. "Output" includes the model's reasoning. Requests carried by
hand are not counted here.

The **log** on the right is the program's live output, with local time on each
line. A rule separates one run from the next. The button above it folds it away,
and the chunk map takes the full width; the program remembers this.

## The book's tabs

In the header, beside the book's name, are its tabs, the same on every screen of
the book: **Monitor**, **Glossary**, **Passport**, **Book** (FB2 and text),
**History** (everything that changed the translation, with undo). The **"?"** on
the right opens the article about the screen you are on.

## What to do in the usual cases

**The translation is done, what next.** Open "Assess translation", decide on the
findings, run "Fixes", then "Export".

**A chunk is red — refused by the filter.** This model will refuse again. Switch
the model or the provider in Settings and translate again: only the refused
chunks are picked up. A local model has no such filter.

**A request does not fit the quota.** The card says so in numbers. Pick the
"By hand" tab or another provider.

**One word needs fixing across the book.** Open any chunk and press
Ctrl+Shift+F: a search across all chunks and a replace in the translation.

**Something went wrong.** Open "History": everything that changed the text, with
an undo button.
