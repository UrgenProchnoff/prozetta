# The monitor: a book's main screen

The monitor is one book, whole: what state it is in, what to do with it next, and
what the program is doing this minute. Everything that runs a translation lives
here; the other pages — glossary, passport, history, a single chunk — open from
here and lead back.

The screen reads top to bottom, and the order is not arbitrary. At the top, where
the book stands. In the middle, what it has become. On the right, what is
happening right now.

## Two modes: chunk by chunk and in a chat

At the top is a switch: **"In a chat" / "Chunk by chunk"**. This article
describes translating chunk by chunk: each chunk is translated on its own, with
hints from the glossary, and a free Google key is enough.

In a chat, a model with a million-token window holds the whole book in one chat,
and the monitor's steps are different: preparation, batch translation, fixes.
The translation comes out noticeably more consistent, but it needs a strong
model: through the agy agent, by API, or in a web console such as Google AI
Studio. It has [an article of its own](CHAT.en.md);
in that mode the "?" in the header opens it.

A new book opens in a chat. The mode can be switched at any time: both write
into the same chunks, glossary and passport.

## The pipeline: seven steps, and where you are on them

The row of circles at the top is the whole path from a file to a finished
translation. A circle is solid when the step is done, dotted when it is not, and
filled while it is running.

**Extraction** reads the book chunk by chunk and pulls out names, titles and
terms — everything that has to read the same way from beginning to end. The line
under it counts chunks: `129/129`.

**Glossary** is what was extracted, gathered into one list: `513 terms`. Not a
finished answer but a draft worth reading through. The Glossary tab in the header
opens it.

**Glossary review** is one call for the whole book: the model reads the entire
text and the entire list, says what is wrong with it, and grades the glossary as
a whole. The line gives which review this is, what it found and the grade:
`#2 · 59 findings, score 6`. Nothing is applied on its own.

**Passport** holds the decisions that are made once for a whole book and cannot
be made inside a single chunk: what person the narration is in, what tense, the
form of address, who the cast are and what gender, how direct speech is set. Its
line reads `first person, 1 character`. Without a passport every chunk decides
these again — and decides differently.

**Translation** is the work itself: chunk by chunk, each checked and corrected
after drafting. Its line: `129/129`.

**Translation review** is another whole-book call, this time over the finished
text. It finds what cannot be seen from inside one chunk: a broken register,
terms that disagree, a joke that went missing. Its line: `#2 · 10 findings, score
7`. The number is which review this is; one made before reviews were counted has
none.

**Export** puts the chunks back together into a book. Its line says `built` or
`stale` — stale meaning the text was edited after the file was assembled, so what
is on disk is no longer what is in the project.

The step with a **star** is the one the program suggests doing next. Dotted steps
that can be skipped say so on hover: "optional — it improves the translation, but
the book will translate without it".

## The recommendation line and Start

Under the pipeline sits one sentence about what to do next, and the button that
does it. The sentence follows the state of the book:

- "Project not created. Start with Extraction — it pulls the names and terms out of the book."
- "Terms extracted, but the glossary is empty. Check or fill in the glossary
  before translating."
- "Advice queued from the review: 7. Run Translation — it fixes only the marked
  chunks."
- "The review found places to fix: 14 — accept or dismiss them in the review
  below." Start is hidden here: what comes next is your decision, not a run.
  **"To the findings ↓"** leads to "Review of the finished translation". To
  assemble the book as it is, pick Export on the roadmap.
- "Every chunk is translated. You can assemble the book (export) or open a chunk
  to edit by hand."

The button names its step: **"▶ Start: Translation"**. Until you pick a step on
the roadmap yourself it is aimed wherever the recommendation points, and it moves
when the recommendation does. Click a circle and the button follows you from then
on, the recommendation staying as the sentence in the line.

Stop halts a run. Everything already translated stays: the next run picks the
book up at the chunk it was abandoned on.

## The chunk map

The grid of numbered cells is the whole book. One cell is one chunk of text,
around four thousand characters. **Every cell is clickable**: it opens a page with
the original, the editable translation, and that chunk's history.

The legend above the map is split by step — the same steps as the roadmap at the
top. The same words mean different things depending on which step left the mark:
"refused by filter" during Extraction and during Translation are two different
refusals and two different marks. The rule is simple: **the top corners are set by
Extraction; the colour and the bottom corners by Translation and what came after
it.**

**Extraction** — the top corners, both red:

- **top left** — refused by filter: the content filter refused this text, and its
  terms never reached the glossary;
- **top right** — never got here: Extraction did not finish on this chunk, it has
  no terms, and the translator will get it without a cheat sheet.

**Translation** — the colour of the cell, and one corner:

- **green** — approved: the translation passed its check;
- **yellow** — best effort: never approved, the best of the attempts kept;
- **blue** — in progress right now;
- **red** — refused by filter, this time during Translation;
- **grey** — queued, not translated yet;
- **yellow corner, bottom right** — disputed: translator and reviewer could not
  agree, and a human should look.

The number under the index is the checker's score, and it **shows only when it is
below ten**. An empty cell means ten. A marker should mark the exception, not the
rule: a map of 129 tens would say nothing at all.

**Assess translation** — the violet marks:

- **violet frame** around the cell — waiting for a fix: advice from the review
  sits on the chunk, and the next Translation run will act on it;
- **violet corner, bottom left** — corrected: the chunk has already been rewritten
  on that advice.

The frame means work ahead, the corner means work done. A chunk can carry both
when a second finding lands on it.

When in doubt about a mark, hover over the cell: its tooltip names every one of
them in words.

## Translation review

A folded section under the map. Its heading carries the verdict: `#2 · score 7/10 · 10
open, 35 closed by editing, 14 rejected · 7 queued`.

Inside is the list of findings. Each one is **a decision, not a notification**:

- **Accept** — the advice is queued on that chunk, and the next Translation run
  fixes it. The chunk's cell gets a violet frame, and the finding moves from the
  list to the "Queued for fixing" block; take it out of there and it comes back
  to the list.
- **Dismiss** — the finding is wrong; hide it.
- **Done** — you dealt with it yourself, by hand.
- **Move to the glossary** — a glossary finding comes with a ready edit of the entry
  (shown as a "✎ Glossary: …" line). The edit goes to the glossary editor's list
  of proposals and is accepted there, like a glossary review finding. The finding
  stays, marked "in the glossary": the edit does not change chunks already
  translated — queue them with the button showing the chunk count, or mark it
  "Done".
- **Move to the passport** — a passport finding becomes a note for the
  translator and goes into the passport as a proposal, marked "from the
  translation review". Accept or reject it on the passport page; the finding on
  the monitor is closed.
- **Open the glossary / Open the passport** — only a link to the page. It stands
  where the move button would, when there is nothing to move or it has been
  moved.

Ready edits for the glossary and the passport come with reviews made after this
version; earlier reviews have no such buttons.

The button with the chunk number opens that chunk **on the quote itself**, which
arrives selected in the editable text.

The list runs **in book order**, not by importance: findings on one chunk stand
together, and the order matches the map. Importance is the number beside the
chunk — `3/56`, say: the model lists findings worst first, and this is the
finding's place in that list. The number does not change as others are dealt
with.

A dismissal is not a deletion: at the end of the list is a folded **Dismissed
findings** block, each with a **Take back** button that returns it to the open
ones. Dismissing is a judgement, and a judgement can be hasty — the more so when
there are sixty findings to make it about.

Above the review is a folded **Queued for fixing** block: everything the next
Translation run intends to correct, chunk by chunk, each with a **Remove**
button. It is shown even when there is no review at all — advice outlives the
review it came from, since a second pass writes new findings while what was
accepted from the first stays on its chunks.

A finding leaves the list on its own once the text it complained about is gone.
That includes an edit by hand that only split a line: the passage is compared with
its line breaks. Nothing is applied without you.

When a quote crosses a line break, the card shows the passage **as the
translation has it**, with the breaks marked ⏎. The model writes its quotes on
one line and sometimes judges by them, complaining that a reply is "run into the
narration" when it is already on a line of its own. With the breaks in view, a
finding like that is plain at once.

**Dismiss** and **Done** survive a second review. A new finding of the same kind
about the same place in the text — even quoted a word earlier or a word later —
gets the earlier decision. Taking such a finding back takes back the one it
inherited from as well.

## Your own correction

A folded block above the review, for instructions you write yourself: you read
the translation and noticed the narrator's gender slipping in one scene, or a
name rendered two ways across several chapters. The correction joins the same
queue as accepted review findings, and the next Translation run fixes only the
chosen chunks by it — just as it does with the model's advice.

- **What to fix** — the instruction itself, required.
- **Quote** — the phrase in the translation it is about; optional, but it helps
  the translator find the place.
- **Chunks** — by number and range (`3, 7-12, 40`), by searching the text — in the
  translation or the original — or both together.

"Show chunks" first shows which chunks the correction will land on. Only chunks
already translated can be corrected: the others are named and skipped. A queued
correction appears under "Queued for fixing", marked "your own", and can be
removed like any advice.

## Run by hand

The second route for whole-book calls — the glossary review, the passport, the
translation review. What blocks the API route is not the size of the model's
window but the **quota on input tokens per minute**: on a free tier it runs out
long before the window does.

Build prompt prepares text you can paste into a web console — Google AI Studio,
for instance, where the window is a million tokens and no API key is needed. The
answer is pasted back into the same box and goes through **exactly the same
checks** as an API answer: every finding must carry a verbatim quote, and the
quote must be findable in the text.

When an answer is refused, the reason stays under the box — it does not fade, and
it can be selected and copied. For broken JSON it carries the line and column in
your own text, the line itself, and, when the breakage is a familiar one, what to
do about it. The most familiar: a model splits one long field into two paragraphs
and gives the second no field name, in which case the parser's own message points
at the end of the following line while the line above it is the guilty one.

The manual route can also do something the API one cannot: only through it can the
**original** be sent alongside the translation. That is twice the tokens — and it
finds errors of meaning that the translation alone cannot show.

## Token spend

What this run cost and what the project has cost in total, broken down by kind of
call. Useful when you are paying per token, or running into a quota.

"Output" includes the model's thinking: with a thinking model there is often more
of it than of the answer itself. That is how providers count it when they bill.
Calls you ran by hand in a web console are not here — the program did not make
them.

## The log on the right

The program's live output — the same thing the terminal shows, without having to
find the terminal. A separator is written between runs, so it is clear where the
last one ended and this one began. The history survives restarting the program.

Each line starts with the local time it appeared: you can see how long a chunk
took and how long the model spent on a single answer.

## The book's tabs

In the header, beside the book's name, are its tabs, the same on every screen of
the book:

- **Monitor** — this screen.
- **Glossary** — the editable term list, and the glossary review with it.
- **Passport** — the whole-book decisions, editable by hand.
- **Book** — assemble a book with a cover and a table of contents, as FB2 or text.
- **History** — everything that changed the translation, with time, chunk and kind
  of change, showing the change itself and offering an undo.

On the right of the header, the **"?"** opens the article about the screen you are
on. The **"⬇ Translation"** button above the pipeline, on the right, downloads the
finished text.

## What to do in the usual cases

**The translation is done; what now.** Run the translation review — it reads the
book whole and sees what per-chunk work cannot. Work through the findings, run
Translation again (it fixes only the marked chunks), then Export.

**A chunk is red — refused by the filter.** The model declined this text and will
decline it again. Change model or provider in Settings and run the stage again:
only the refused chunks are picked up, nothing else is touched. A local model has
no such filter.

**A call does not fit the quota.** The program says so with a number: "does not
fit the model's limit: 215,000 tokens against a limit of 200,000." Open Run by
hand and carry the prompt to a web console.

**One word needs changing across the whole book.** Open any chunk and press
Ctrl+Shift+F. The search covers every chunk at once, in the translation or in the
original; replace works on translations only, and one undo takes it all back.

**Something went wrong.** Open History: everything that changed the text is there,
newest first, showing the change and offering to undo it. An undo is recorded
rather than erased — so it can be undone in its turn.
