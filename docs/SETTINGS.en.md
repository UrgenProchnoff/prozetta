# Settings: who translates, and with what

This screen answers two questions: **which model does which job** and **how to
reach it**. Everything else is detail you can leave alone.

At the top is a **Simple / Advanced** switch. Simple shows only what is needed;
the rest — chunk size, how strict the checker is, how many attempts — is under
Advanced.

## Readiness

The first card says in plain words what is missing: "Missing: Google key. Fill it
in and you can start", or "Everything is filled in — you can translate a book."
That is the place to begin.

## Two jobs

**The main model** translates the book chunk by chunk and checks the result. There
is a lot of this work: a book costs hundreds of requests, so price and speed matter
here more than depth.

**The large model** makes the whole-book requests — the passport, the glossary
assessment, the translation assessment. There are only a handful, but each one reads the entire
book, and here depth is exactly what matters. It can be turned off: the passport
and the assessments then become unavailable, and translation still runs.

The large model has a **thinking level**: how much the model thinks before it
answers — "model decides", low, medium or high. It applies to Google (Gemini)
only. High gives a more considered answer to a whole-book request, but takes longer,
and the thinking spends the same "Answer length limit" as the answer itself —
raise it with high. Models that cannot think (Gemma, for instance) refuse such a
request: check with the Test button after changing it.

**"How to send by default"** — **CLI agent** (agy or claude) or **API**. That is how the
large model's requests go for a book that has not picked its own delivery tab
yet: the passport, the assessments, translating in a chat. By hand is the
book's own choice, on the monitor. **"API provider"** — where its requests by
API go, also while the default is the CLI agent: the "API" tab marks it ★. The
model and the other fields below are for the API.

The large model's card shows only what works with the API provider chosen. With
Google, "Your own computer" and "Another service" the address and key come from
their cards, and instead of empty boxes one line names the card and says
whether the key or address is set there. Only "OpenAI-compatible (own address)"
has an address and key of its own. The thinking level shows only with Google.
With Google there is also **"↓ Load models"** under the model field, as on the
Google card; if the chosen model's window is smaller than the whole-book request
limit, the card says so. A book model turned off leaves the switch alone.

Each job picks a provider from the cards below. The same card can serve both.

## Providers

Where to connect and with what. Filled in once.

A card of its own — **CLI agents**: command-line programs that send requests on
a subscription, with no API key. There are two, agy (Antigravity) and claude
(Claude Code). For each the card shows whether it is installed, its default model
from the list it offers the subscription, and the quota left; for claude also the
thinking level. An agent has to be installed and signed in to once in a terminal.
A request through claude may be up to 500 thousand tokens, and its quota is shared
with your own work in Claude Code. A request through agy may be up to 800 thousand tokens, 500
thousand for Claude and GPT models. Google does not support such use on consumer
plans, and Claude's limits assume ordinary individual use: at your own risk. More in the [help on translating in a chat](CHAT.en.md).

Each API provider has a **"Chat limit by API"** (`chatTokens`) in the detailed view: how
far a chat by API grows and how large one request may be. The monitor's "API"
tab shows it; it is changed only here.

- **Google** — a free tier that is enough for a book. Needs a key from AI Studio.
- **Another service** — anything with an OpenAI-compatible interface:
  OpenRouter, Together, NVIDIA NIM, a vLLM of your own. This card has presets: a
  service you have set up can be remembered under a name, and the dropdown
  switches between them. A preset holds the whole card — address, key, model,
  timeout, temperature and requests per minute, including fields left at their
  defaults. The key only if it was entered here: one from an environment variable
  is not written into the preset, and stays in force when it is applied.
- **Your own computer** — a local model through an OpenAI-compatible address (LM
  Studio, Ollama). No key, no money, and **no content filter** — the only way to
  finish a book whose chunks a cloud model refuses.
- **OpenAI-compatible (own address)** — anything else reachable by that protocol.

Every card has a **Test** — it checks that the key and address work and shows the
latency. And **↓ Load models** — which pulls the list of available models with
their context and output limits, marked as reasoning, context-caching or batch.

## Pipeline

Under Advanced: chunk size, how many attempts, the score at which a translation is
accepted, the score below which it is redrafted, the token ceiling for a whole-book
call.

The defaults come from measurement, and are worth changing only if you know what
you are changing. The most meaningful one is the token ceiling, if your provider's
quota differs.

## The program

One checkbox — **"Check for updates"**. Once a day the program asks GitHub
whether a build newer than yours has appeared, and marks the bottom of the page
if one has. Nothing is downloaded and nothing is sent: it is one request to the
place the program itself came from.

The checkbox exists because the program arrives as an archive, and an archive has
no way of learning that a newer one exists. Clear it and the program stops
asking; finding out about new versions is then up to you.

## How they apply

Changes are written to `src_v4/config.overrides.json` and **apply at the next
stage run**. A run already going will not pick them up.

"↺ Reset to defaults" restores the values from `config.js`.

## What next

Key set, test green — go back to the list of books and load your first one.
