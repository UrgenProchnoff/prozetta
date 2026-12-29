# Glossary: what the book calls its things

A book is translated in chunks, and the model sees each chunk on its own. Without
a shared list of names, a character called *Wei Ying* drifts into *Weiying* and
*Young Master Wei* a hundred pages later. The glossary is that shared list:
names, places, organisations, terms, and how each is to be translated.

The Extraction stage builds it, but it is a **draft**. Read it through before
translating: one correction here is cheaper than a hundred in the finished text.

## How the glossary reaches the translation

Everything else on this page follows from one fact: the model translating a
chunk **does not see the whole glossary**. Before each chunk the program looks
for glossary entries in its text and hands the translator only the ones it
finds — a short cheat sheet, one line per entry:

```
Maria Johnson -> Мария Джонсон (жен) — Верховный лидер Las Águilas Rojas (титул Феникс)
Phoenix -> Феникс — титул
```

The line holds the original, the translation, the gender (names only) and the
start of the note. It follows that:

- **An entry is found by its original, as a whole word, exactly.** The entry
  "Maria Johnson" does not fire in a chunk that says only "Johnson", and
  "Flourisher" does not fire where the text says "Flourishers". Every spelling the
  book uses needs an entry of its own.
- **A name is matched with its case, everything else without.** A character
  called Face, typed as a name, does not fire on every "face". A name gets two
  allowances: a leading article in either case ("the Advocate" for the entry "The
  Advocate"), and the whole name in capitals ("FACE").
- **The note is a dossier for the translator.** It arrives with the name in every
  chunk the name appears in, so it should answer "who is this": role, relations,
  key facts. The translator gets the first **120 characters**; the rest is cut.
- **Editing the glossary does not change text already translated.** It applies to
  the chunks translated after it.

[Translating in a chat](CHAT.en.md) is different: the model gets the whole
glossary at the head of the chat and knows a word in any form, with a short
reminder in each turn. Entries for a word's forms matter less there, but are
still of use if the book is translated chunk by chunk.

## The table

- **Original** — as written in the book. This is what the entry is found by.
- **Translation** — how it should read in the target language.
- **Type** — `name` (a person or a being) or `term` (everything else). The type
  decides whether case matters in matching and whether gender is passed on.
- **Gender** — masculine, feminine, neuter. For Russian this matters: agreement
  around a name depends on it ("Элейн сказала", not "сказал").
- **Notes** — the entry's dossier, see above. A name form has a `= …` link here —
  see below.
- **#** — how many chunks the entry is found in. Zero means the book never uses
  that spelling: the entry is invented or written in the wrong form.
- **✕** — delete the row.

Edits in the table are not saved on their own — press "Save". Until then they can
be undone by simply leaving the page. Decisions on findings, by contrast, are
saved at once — see "Glossary assessment".

### When the book is already translated

A glossary edit does not change the finished translation by itself. Once you save a new
rendering or gender of a word that translated chunks have, a strip appears above the
table. **"Show"** opens the list: what became what, and how many chunks do not show the
new rendering. Tick what you want, and the chunks are queued for Fixes on the monitor.

The new rendering is looked for approximately, by the beginnings of words, so you can
also take every chunk with the word. A wrong gender cannot be found in the text: it
starts unticked, for you to decide. Changes add up while you stay on the page; leaving
it or pressing **"Not needed"** drops them. Entries added or removed, and notes, are
not counted.

## The toolbar

- **Search** — across original, translation and notes at once.
- **+ Term** — add a row by hand.
- **Reference check**, **Clean-up** — check the glossary against the series'
  previous book's translation, and remove what it does not need; described below.
- **Counter** — how many rows are shown out of how many.
- **Filter** — show one group of rows rather than all. Options appear only when
  they have something in them: "model findings", "errors", "forms of one word",
  "people: forms of names", "untranslated", "not confirmed by the earlier book".
  Each is described below.
- **Order** — as in the file, by original or by translation. It changes the view
  only: the file is saved in its own order.

## One person under several names: the main entry and name forms

### The problem

A book calls one person several things: "Maria Johnson", "Johnson", "Ms
Johnson". Extraction files each spelling as a separate entry, and each gets its
own note — from whichever chunk it was found in:

```
Maria Johnson   Мария Джонсон   f   Supreme leader of Las Águilas Rojas (title: Phoenix)
Johnson         Джонсон         m   a participant in events
Ms Johnson      г-жа Джонсон    f   Maria Johnson — secret leader of Las Águilas Rojas
```

Deleting the extra ones is not an option: in a chunk that says only "Johnson",
only the entry "Johnson" fires — delete it and the translator never learns who
this is. But leaving them as they are is bad too: in that chunk the translator
gets the thin note "a participant in events" and the masculine gender.

### The solution

One entry is made the **main** one, the others its **name forms**. A form stays in
the table and is still found in the text by its own spelling, but **takes its
gender and note from the main entry**. Only the translation is its own: "Ms
Johnson → г-жа Джонсон" still shows how to render the form of address.

What makes an entry a form is its note: an `=` sign and the main entry's name, and
nothing else:

```
Maria Johnson   Мария Джонсон   f   Supreme leader of Las Águilas Rojas (title: Phoenix)
Johnson         Джонсон             = Maria Johnson
Ms Johnson      г-жа Джонсон        = Maria Johnson
```

### What changes for the translator

A chunk that says only "Johnson":

```
before:  Johnson -> Джонсон (муж) — a participant in events
after:   Johnson -> Джонсон (жен) — Supreme leader of Las Águilas Rojas (title: Phoenix)
```

A chunk where several forms appear — one line instead of three:

```
Maria Johnson / Johnson -> Мария Джонсон / Джонсон (жен) — Supreme leader…
```

### Rules of the link

- After `=` you may write the main entry's original or its translation: "= Maria
  Johnson" and "= Мария Джонсон" work the same.
- Both entries must be of type `name`.
- There must be exactly one main entry, and it must not be a form itself: no
  chains.
- If any of these fails, the entry works as an ordinary one, and the "errors"
  filter says why the link does not work.
- The form's own gender and note are not used — they can stay empty.
- Renaming the main entry in the table updates its forms' links by itself.
- To unlink a form, erase the link from its note or press "Unlink" on the card,
  see below.

### A surname several people share

If the book has Rex Redman and Candy Redman, **do not link** the entry "Redman"
to either: in one chunk it is him, in another her. If the surname's gender
differs from the gender of someone's full name, the program drops the gender
from the surname by itself — it goes to the translator without one, and the full
names keep theirs.

## The "people: forms of names" filter

You do not have to type links by hand: the program works out which names look
like forms of one person and shows them as **one card per person**.

### How forms are found

Forms of address (Mr, Mrs, Ms, Miss, Mister, Dr, Captain, Detective and the like)
and articles are set aside. A name is a form of another if **all its remaining
words are in that other name**:

- "Johnson" and "Ms Johnson" are forms of "Maria Johnson";
- "Ida Willie" and "Mrs. Ida Willie West" are forms of "Ida Willie West";
- "Captain Zephyr" is a form of "Zephyr" (the same words; the name without the
  title becomes the main entry).

A form is offered to the fullest name that has all its words. If there are
several ("Redman" beside Rex Redman and Candy Redman, "Deborah" beside Deborah
One and Deborah Two), the form appears on each of their cards, but **unticked**
and marked "?": the program does not know who it is and does not guess.

What this does not see: nicknames and titles that share no word with the name
("the Phoenix" for Maria Johnson), different spellings of one name ("Anna di
Malta" and "Anna de Malta"), entries of type `term`. Those are linked by hand, by
writing the link in the note.

Shared words do not guarantee one person: "Delia" may not be the same as "Real
Delia". So a card is only a proposal. Nothing changes until you press "Apply".

### Working with a card

1. **"main entry" column** — pick the entry whose gender and note all the forms
   will get. The fullest name is picked by default.
2. **"name form" column** — tick the forms that belong to this person. Untick
   those that do not.
3. **Notes** — use the round button to pick the best existing one; it goes into
   the "Shared note" field, where it can be edited. The counter to its right shows
   the length: the translator gets at most 120 characters. "Join notes" strings
   together the notes of the ticked forms with ";" — no model, but usually long.
   "Combine with LLM" asks the main model to condense them into one; only names
   and notes are sent, not the book.
4. **Gender** — one for the whole group. A ⚠ on a form means its gender or
   translation differs from the main entry's: check it.
5. **"Apply"** — the main entry gets the shared note and gender, the forms get
   `= …` links. This is saved at once.

"Unlink" removes all the group's links, also at once. Forms already linked appear
on the card, so a group can be rebuilt at any time. While the table has unsaved
edits, both buttons are unavailable.

## The "forms of one word" filter

This filter is about terms, not people. Extraction files "replenisher" and
"replenishers" as two different terms and translates them separately:
«восполнитель» and «восстановители». The book comes out calling one thing by two
words.

Two entries are forms of one word if, with a leading article set aside, one is
the start of the other and what is left over is short (up to three letters) with
no space: "replenisher"/"replenishers", "cyte"/"cytes"/"cytes'",
"exchange"/"the exchange". "Swapper" and "Swapper movement" are not forms: the
leftover is a whole word.

A group is shown **only if its translations differ** — even by a capital letter.
The groups with the least similar translations come first; a difference in
capitals alone («обмен»/«Обмен») is also ranked high — it is almost certainly an
error. What to do with a group is your call: usually, make the translations
agree. Do not delete the entries themselves: each spelling is needed to be found
in the text.

## The "errors" filter

Only what can be checked against the book and the glossary itself:

- **Absent from the book** — zero matches. The entry is invented or written in
  the wrong form. Correct the original or delete the entry.
- **Case duplicate** — "ELAINE" and "Elaine". Keep one. The name "Crystal"
  and the term "crystal" are not a duplicate: they are two entries, and both are
  needed.
- **One name translated two ways** — "Ida Willie West → Ида Уилли Уэст" but "Ida
  Willie → Айда Уилли". Make them agree. For name forms the check is stricter:
  if a form and its main entry share a word in the original, they must share a word in the
  translation too («Редмен» beside «Рекс Редман» is marked).
- **A "= …" link that does not work** — with the reason: no such entry, several
  of them, the target is a name form, the entry has the wrong type.

Gender is not in it. The program can guess gender from the pronouns in the
text, but it is wrong more often than it helps: a pronoun next to a name often
belongs to someone else.

The "untranslated" filter is separate: entries left in Latin script. That is not
a mistake but a transliteration decision — though it is worth checking that the
decision is the same for similar terms.

## Glossary assessment

The model reads **the whole book and the whole glossary** in one request and
finds what can only be seen with everything at once: wrong notes, one person in
several entries, missing names, wrong translations and genders.

The request goes from the "Ask the model: Glossary assessment" card: by hand,
through a CLI agent or by API. If the book and the glossary do not fit the API
limit, pick the "By hand" tab: the program builds the text for a web console,
Google AI Studio for instance, and the answer goes through the same checks.

Above the findings are the assessment's number and a score from 1 to 10 with its
reason. It is the model's opinion, not a precise measure. Every finding has a
quotation from the book; findings whose quotation the program cannot find are
discarded.

**What it looks for depends on the book's mode.** Chunk by chunk, each fragment is
translated with its own hints, so notes and separate entries for a word's forms
matter. In a chat the model knows the whole glossary, so wrong translations and
genders come first, with entries that catch another person or an ordinary word.
There the program discards a new form of a word already known, a word from a single
chunk (unless it is a namesake of someone in the glossary) and a correction that
only adds to a note. If you switch a book from the chat to chunks, ask for the
assessment again.

### Deciding the findings

None applies itself. A finding has three answers:

- **Accept** — the edit goes into the glossary: the entry is corrected, deleted,
  added or made a name form.
- **Dismiss** — the finding is wrong. A new assessment will not repeat it.
- **Done** — you have already fixed it yourself.

**A decision is saved at once**; it needs no "Save". While the table has unsaved
edits the decision buttons are unavailable: save the table first. They are also
unavailable while a stage is running.

Dismissed and done findings sit in the **"Decided findings"** list, each with a
**"Restore"** button. An accepted edit is undone in the table, like any other.
The number on the "Glossary" tab says how many findings wait for a decision. A
new assessment can be asked for once all the earlier findings are decided.

**"Accept all"** takes at once everything that needs no choice and saves the
glossary straight away. The program first shows how many entries will be edited,
linked, removed and added. Merges, corrections to the passport, and links where
both entries have a note are left to decide one by one.

### Disagreements with the passport

The translator gets both the glossary and the passport, so the model compares them:
the notes (except rejected ones) and the characters' dossiers. Where a word, a name
or a gender differs, it decides from the book which is right. If the glossary is
wrong, that is an ordinary edit of the entry. If the passport is, the finding is
marked **"passport"** and stands above the table: the whole text of the note or
dossier, with the changes marked. **Accept** replaces that text in the passport at
once; the decision on the note itself and its boundaries stay. A "checked" entry
always outranks the passport. If the note has been changed since, the finding
disappears.

A chat already open learns of a corrected passport with its next turn.

### Link and duplicate

A **"link"** means the model takes the entry for a form of another entry's name
("Captain Zephyr" is "Zephyr"). Instead of "Accept" it has two buttons:

- **Link** — make the entry a name form. If the main entry has no note or gender,
  it takes the form's; if both have notes, the program first shows which one will
  be replaced.
- **Duplicates** — open that person's card, the same one as in the "people"
  filter: there the main entry, the note and the gender are chosen for all forms
  at once.

A **"duplicate"** is a real repeat: one spelling twice, with and without an
article ("The Scavenger" and "Scavenger"). A merge that would leave part of the
text without an entry is discarded by the program.

### Findings from the translation assessment

On the monitor, a finding of the translation assessment has a "Move to the
glossary" button. The edit becomes a finding here, and the glossary opens on it.
It is marked "from the translation assessment", and its quotation is from the
translation, not the original. It is decided the same way, and a new glossary
assessment does not wipe it.

## Reference check and clean-up

Two buttons on the toolbar, whichever way the book is translated:

- **"Reference check"** — check the glossary against the published translation of
  the series' previous book, so names and terms sound the same. Every change's
  quotation is looked for in the previous book; a change whose quotation is not
  found is dropped.
- **"Clean-up"** — the model proposes what to delete from a glossary grown too
  large. It leaves entries marked "checked" alone.

A button opens a card with the sending tabs and the buttons "Build the requests",
"Send", "Apply"; the details are in the [help on translating in a
chat](CHAT.en.md). The requests are large: by API they go only if they fit the
provider's chat limit ("chat up to"). While the glossary has unsaved edits the
card is unavailable: the requests are built from the saved file.

The answer joins the same list of findings and is decided the same way. The line
above the findings says where they came from.

## Not confirmed by the earlier book

In a chat, the glossary is made by the [preparation](CHAT.en.md): the model
reads the whole book and names the names and terms at once, with no
chunk-by-chunk extraction. If it was given the previous book's translation, it
takes some translations from there and looks for each one's quote there. The
filter **"not confirmed by the earlier book"** gathers the entries whose quote
could not be found. Check each one's translation and mark the entry checked: it
then leaves the filter.

## Import from another book of the series

The second book of a series has to name its people and things the way the first
did, and a glossary extracted afresh promises nothing of the kind. "Import from
project…" takes the glossary of another project translated into the same
language.

Only entries this book uses come across — found by the same whole-word search
that puts terms into the prompt. A name form that comes across brings its main
entry, so the link stays whole. Before anything is applied you see:

- **new entries** — listed with ticks; untick any you do not want;
- **different renderings** — one original translated differently in the two
  books; the series' rendering is selected by default, for consistency;
- **fill-ins** — the rendering matches, and this book's entry has no gender or
  note.

The import changes the glossary on the page only: the usual Save writes it.
Entries that came across are marked "series", and the "from another book" filter
gathers them. Their notes describe that book — in a sequel ranks, relationships
and fates may have changed, and the glossary assessment helps bring them up
to date.

The best moment is right after term extraction: the book has its glossary, and
translation has not started.

## Deleting

The ✕ on the right deletes a row at once, without asking — but only on screen:
until "Save", leaving the page brings it back. Before deleting, consider whether
the entry is needed to be found in the text: another spelling of a name is better
linked to its main entry than deleted.

## What next

Glossary read through — go back to the monitor and run the passport, then the
translation. If the book is already translated, editing the glossary will not
affect the finished text: that is corrected in the chunk editor or by
translating again.
