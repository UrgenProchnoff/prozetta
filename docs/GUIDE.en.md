# prozetta for beginners: from installing it to a finished book

This walkthrough is for people who do not run programs "from the command line".
No special knowledge is needed.

**What you will need:**

- a computer with Windows, macOS or Linux, and an internet connection;
- a Google account, for a free key;
- a book as a plain `.txt` file;
- 15–20 minutes to install. Translating the book itself takes anywhere from an
  hour to a day, depending on its size and on the free tier's limits.

Steps 1–5 are the installation, done once. Steps 6–9 give you a finished
translation; steps 10–11 improve it and make a book for a reader app. At the end:
how to update, and what to do when something does not work.

---

## Step 1. Install Node.js

Node.js is what prozetta runs on. It is installed once, like any other program.

1. Open [nodejs.org](https://nodejs.org/) and download the **LTS** version (the
   button in the middle).
2. Run the installer and accept the defaults all the way through
   ("Next → Next → Install").

On Linux you can use your repository instead: `sudo apt install nodejs npm`
(Ubuntu/Debian) or `sudo dnf install nodejs` (Fedora).

You do not have to verify the installation: if something went wrong, prozetta will
say "Node.js not found" at the next step.

## Step 2. Download prozetta

1. Open the project page: <https://github.com/UrgenProchnoff/prozetta>
2. Press the green **Code → Download ZIP** button.
3. Unpack the archive somewhere convenient, `Documents` for instance — you get a
   `prozetta-main` folder.

If you have git, this does the same: `git clone https://github.com/UrgenProchnoff/prozetta.git`

## Step 3. Start the program

**Windows:** open the program's folder and double-click **`start.bat`**. If Windows
shows a "Windows protected your PC" warning, press "More info" → "Run anyway".

**macOS / Linux:** open the program's folder in a terminal and run:

```bash
./start.sh
```

What happens:

1. On the **first** run the script spends a couple of minutes installing
   dependencies — let it finish.
2. The server starts, and as soon as it is ready your browser opens
   `http://127.0.0.1:3457` by itself. If it does not, type that address in.

> **Important:** the black window (the terminal) *is* the running program. While a
> translation is going, do not close it. The browser tab can be closed at any
> moment — the translation carries on, and the tab can always be opened again.

To shut the program down, close the terminal window (or press `Ctrl+C` in it).

## Step 4. Get a free Google key

A Google model does the translating. For the program to reach it you need an API
key, a long string like a password. The free tier is enough for translating books,
though it limits the speed.

1. Open [aistudio.google.com](https://aistudio.google.com/) and sign in to your
   Google account.
2. Press **Get API key**, then **Create API key**.
3. Copy the string that appears: it starts with `AIza…`.

> Do not publish the key or send it to anyone. The program keeps it on your
> computer only, in `src_v4/config.overrides.json`.

## Step 5. Paste the key into the settings

1. Open **Settings**: the ⚙ icon at the top right.
2. In the **"Main model"** card the provider should be **Google**.
3. Below, in the **"Google"** card, paste the key into the **"Access key"** field.
4. Press **"Save"** at the top of the page.
5. Press **"Test"** in the "Google" card. If everything is right you get a "✓" and
   the response time. If it says "✗ error", see "Common problems" at the end.

> **Which model to choose.** It is named in the "Google" card, in the **"Model"**
> field. On the free tier **`gemma-4-31b-it`** and **`gemma-4-26b-a4b-it`** suit
> well: Google allows up to 1500 requests a day on them. One chunk of a book takes
> several requests. If the day's limit runs out, the translation can go on
> tomorrow from the same place.
>
> Gemma models have a content filter that cannot be switched off, and may refuse
> rough scenes. "Common problems" says what to do then.

## Step 6. Load the book and create the project

The book has to be a `.txt` file:

- from **Word**: "File → Save As → Plain Text (*.txt)";
- from **FB2 or EPUB**: convert it, with the free
  [Calibre](https://calibre-ebook.com/) for instance.

There is no need to check the encoding: the program works it out.

1. On the **Projects** page press **"Upload a book (.txt)"** and choose the file.
   The **Monitor** opens: the book's main screen.
2. In the **"Project"** card pick the **"Chunk by chunk"** mode: it works with the
   free key.
3. Check the **target language** and the **suffix**, the ending of the finished
   file's name, as in `Book_en.txt`. They cannot be changed later.
4. Press **"Create the project"**. The program cuts the book into chunks.

> The other mode, **"In a chat"**, takes the book through one chat with a strong
> model. The translation is more even, but it needs the agy program, a paid key or
> carrying requests by hand. It has [an article of its own](CHAT.en.md).

## How the monitor works

At the top are the book's phases: **Project → Glossary and passport → Translation
→ Assess translation → Fixes → Export**. Clicking a phase opens its card.

The **"Next: …"** line in the card says what to do, and the blue button does it. If
the button is unavailable, the reason is beside it. You can simply follow that
line; the steps below explain what each one is for.

If something on a screen is unclear, press **"?"** at the top right: the help for
that screen opens.

> **Want a quick result?** Open the **Translation** phase and press
> **"Translate"**. The program warns that there is no glossary; agree. For a short
> text that is enough. In a book, names may come out differently.

## Step 7. Prepare the glossary and the passport

Every chunk is translated separately. To keep names, gender and forms of address
the same from chapter to chapter, they are decided beforehand, once for the whole
book. All of it is in the **Glossary and passport** phase.

1. **Gather the glossary.** Press **"Extract"**. The program reads the book and
   lists its names and terms with their translations.
2. **Build the passport.** Press **"Build the passport"**. The model reads the
   whole book and records who narrates, whether address is formal or informal, who
   the characters are and what gender.
3. **Decide the passport's notes**, if there are any. Press **"Decide the notes"**
   and accept or dismiss each. Only accepted ones reach the translator.
4. **Look over the names.** Open the **"Glossary"** tab, correct the names'
   translations and press **"Save"**. This is the most useful work to do by hand:
   one edit here replaces dozens in the finished text.

If you like, run the **"Glossary assessment"** in the same phase: the model checks
the glossary against the book and proposes corrections.

> **If the book does not fit the request.** The passport and both assessments send
> the whole book, and the free tier limits the size of a request. It can then be
> carried by hand, with no key needed:
>
> 1. pick the **"By hand"** tab in the card and build the request;
> 2. copy it and paste it into a new chat at
>    [aistudio.google.com](https://aistudio.google.com/);
> 3. copy the model's whole answer, paste it into the field under the request and
>    press **"Take the answer"**.

## Step 8. Translate the book

In the **Translation** phase press **"Translate"**. The program translates chunk by
chunk and checks each one.

Below is the chunk map: green ones are approved, yellow ones are the best of
several attempts, grey ones still wait. Clicking a cell opens the original and the
translation, which can be edited by hand.

A translation can be stopped with **"■ Stop"** or by closing the terminal. The next
run goes on from the same place.

## Step 9. Assemble the text

When everything is translated, open the **Export** phase, press **"Assemble the
text"**, then **"Download the translation"**. The file is also in the `txt/` folder
inside the program's folder.

That is a finished translation. The next steps improve it and turn it into a book
for a reader app.

## Step 10. Assess the translation and fix what is found

From inside one chunk you cannot see that a term in chapter seven came out
differently from chapter three. So the model rereads the finished translation as a
whole.

1. In the **Assess translation** phase press **"Assess the translation"**. A score
   and a list of findings appear in the card. If the book does not fit the request,
   carry it by hand as in Step 7.
2. Decide each finding:
   - **Accept** — the edit is queued;
   - **Dismiss** — the finding is wrong;
   - **Done** — you have already fixed it yourself;
   - **Move to the glossary** or **Move to the passport** — the edit concerns the
     whole book; the page where it is accepted opens.

   A decision is saved at once. What was dismissed or done can be restored from the
   **"Decided findings"** list.
3. Open the **Fixes** phase and press **"Fix"**. Only the queued chunks change; the
   rest of the translation stays as it is.
4. Assemble the text again in the **Export** phase.

Repeat if you like: a new assessment reads the corrected translation.

## Step 11. Make a book for a reader app

Open the **"Book"** tab.

1. Fill in the **title** and the **author**: the reader app shows them. The
   **annotation** and the **cover** (JPEG or PNG up to 10 MB) are optional.
2. Press **"Mark the structure"** to have the model find the parts and chapters.
   Without it the program guesses chapters from headings like "Chapter 7" or
   "Prologue".
3. Check the contents and press **"Download FB2"**.

---

## How to update

A new version comes as the same archive. The program says so itself when one
appears: once a day it asks GitHub whether there is a build newer than yours, and
if there is, **"update available"** lights up at the bottom of the page beside
the version. Click it and the changelog opens, with a bar above it carrying two
links: what is in the new build, and how to install it.

Nothing is downloaded and nothing is sent — it is one request to the place you
took the program from. The check can be switched off: Settings → The program →
"Check for updates".

1. Download the fresh ZIP (Step 2) and unpack it **over** the program's folder,
   agreeing to replace the files.
2. Start `start.bat` / `start.sh` as usual.

Nothing of yours is in the archive, so replacing files can lose nothing: project
state and translations live in `projects/`, finished files in `txt/`, and the key
and settings in `src_v4/config.overrides.json`. Neither those folders nor that
file exist in the archive at all.

> Beware of archivers that offer to **empty** the destination folder before
> unpacking. Do not let them: your projects would leave along with the old
> version. What you want is "replace existing files".

If the program will not start after an update, or complains about modules, delete
the `node_modules` folder inside it and start again: the dependencies install
afresh — the same couple of minutes as on the first run.

---

## Common problems

**The browser did not open by itself.** Type `http://127.0.0.1:3457` into the
address bar. Check that the terminal window is open and has no errors in it.

**"Node.js not found".** Go back to Step 1. After installing Node.js, run
`start.bat` / `start.sh` again.

**The key test says "✗ error".** Check that the key was copied whole, with no
spaces at either end. Make sure you pressed Save after pasting it. In some
countries Google AI is not reachable directly and you will need a VPN.

**The translation runs but often reports errors or stalls for a long time.** Most
likely you have run into the free tier's limits (so many requests per minute and
per day). This is not a disaster: the program retries failed requests itself. If
it is the daily limit, stop the translation and run it tomorrow — it
carries on from the same place. You can also lower the request rate (Settings →
"Advanced" → the "Google" card → "Rate limit", 5 for instance) or switch to a model with a more
generous daily allowance — `gemma-4-31b-it` or `gemma-4-26b-a4b-it` (up to 1500
requests a day, see Step 5).

**"Google API returned an empty response (0 candidates)" in the log.** Google's
content filter refused that particular chunk (violence, explicit scenes and so on
— even in fiction); the exact reason is printed beside it in the log
(`promptFeedback` / `finishReason`). During Extraction this is not a problem:
prozetta skips the chunk and carries on, and the chunk gets a red mark in the
top-left corner of its cell on the map — its terms simply do not reach the
glossary.

To get the terms out of the refused chunks anyway: change the model or the
provider in Settings (from Gemma to Gemini, for instance — Gemma's filter is
built in and cannot be switched off, while for Gemini prozetta switches off
everything that can be) and run Extraction again. **Only** the refused chunks are
repeated, the terms found are merged into the glossary, and your own edits in it
are not touched. You can switch the model back afterwards.

If the refusal gets in the way during Translation and changing the model did not
help (Google allows nobody to switch off certain categories), translate the chunk
by hand on its own page and run Translation again: finished chunks are not
recomputed.

**The file will not upload.** Only `.txt` files are accepted. If it is a Word
document or FB2/EPUB, save or convert it to plain text first (see Step 6).

**A book or project with this name already exists.** Rename the book's file, or
delete the old project on the front page (the "Delete" button).

**127.0.0.1:3457 is taken by another program.** Start on a different port: in a
terminal `GUI_PORT=3500 ./start.sh` (Windows: `set GUI_PORT=3500` before running
`start.bat`), then open `http://127.0.0.1:3500`.

**You want a better model, or a different provider.** In Settings you can connect
any OpenAI-compatible service (the "Another service" card) or a model on your own
machine (the "Your own computer" card). How to do it is in the Providers section
of the [settings help](SETTINGS.en.md).
