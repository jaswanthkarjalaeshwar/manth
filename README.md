# Manth

Type in your idea. Manth shows you which open source projects you can build it from and why.

![The result page for one idea](docs/images/results.png)

## What it is

You have an idea for an app. Somewhere on GitHub half of it already exists. The hard part is finding it. You search with the wrong words. You get the famous projects and miss the good small ones. And from the outside you cannot tell if a project really does what it says.

Manth does that work for you. It splits your idea into parts. For every part it looks for projects on GitHub. Then it opens the real code and reads it. At the end you get a short list that says what to use and what for and where the proof is.

```mermaid
flowchart LR
    A["Your idea"] --> B["The parts it needs"]
    B --> C["Search GitHub"]
    C --> D["Look at what the same people also built"]
    C --> E["Read the real code"]
    D --> E
    E --> F["A short list with proof"]
```

The step with the people makes the difference. When somebody works on a good project then they often have another one that nobody knows. A normal search does not show it. Manth does.

## Example

I typed in this idea:

```text
A local-first memory layer for coding agents that stores facts in SQLite
and lets the agent recall them through an MCP server.
```

Manth found three parts and eight projects. Here are three of them:

| Part | Project | What to do with it | How it was found |
|---|---|---|---|
| Memory for agents | [`mudler/LocalRecall`](https://github.com/mudler/LocalRecall) | Install it. MIT license | By search |
| MCP server | [`SamMorrowDrums/mcp-csharp-starter`](https://github.com/SamMorrowDrums/mcp-csharp-starter) | Adapt it. MIT license | Through a person who also works on the MCP server of GitHub |
| Storage | [`marcucio/Cordova-WP-SqlitePlugin`](https://github.com/marcucio/Cordova-WP-SqlitePlugin) | Only study it. No license found and no changes since 2013 | Through a person who also works on a bigger SQLite project |

The last line shows what I want from this tool. It does not only say "here is a project". It also says why you should be careful with it.

Every result links to the exact lines of code that were read.

## Why I built it

I wanted one place where you type in an idea and get the whole picture. Which projects you can use and why you can use them.

You could ask a chat bot. But it can name a project that is dead or does something else or does not exist at all. And it sounds sure every time. So I made one rule for Manth. No project gets on the list before its code was opened and read. An AI model can say what fits. It cannot say that something was checked. Only the program can say that and only after it really read the file.

## When to use it

* You start something new and want to know what is already there
* You want to know if you are allowed to use a project
* You want to give your AI coding agent a list of good parts before it writes everything from zero

## When not to use it

* **As a security check.** It reads code. It does not run it and does not look for holes.
* **To find the most popular project.** GitHub can sort by stars. Manth looks for what fits.
* **For private code.** It sees public projects only.

## Get started

You need [Node.js](https://nodejs.org) 22 or newer.

```
git clone https://github.com/jaswanthkarjalaeshwar/manth.git
cd manth
npm install
npm run dev
```

Open http://127.0.0.1:3100 in your browser.

It starts in demo mode. There it replays the search from the example above. So you can look around without any account. Other ideas will not find much in demo mode.

### Search with your own ideas

For that Manth needs two keys:

1. **A GitHub token.** Create a fine grained token with public read only access and no other rights.
2. **A key for an AI model.** DeepSeek and OpenAI and Anthropic work. A model on your own computer works too.

Copy `.env.example` to `.env.local`. Set `MANTH_MODE=live` and put your token behind `GITHUB_TOKEN=`. On Windows this script asks for the model key and saves it without showing it:

```
powershell -ExecutionPolicy Bypass -File scripts\set-model.ps1
```

On other systems fill in the `MODEL_` lines by hand and set `MANTH_STRATEGY=semantic`. Then start Manth again.

### Use it from your AI agent

Manth has an MCP server. MCP is a common plug that lets AI agents use other tools. Start Manth first. Then add it to your agent. In Claude Code it looks like this:

```
claude mcp add manth -- node --experimental-strip-types /path/to/manth/scripts/mcp.ts
```

Now you can say "Use manth to find open source parts for this idea before you write code". All tools are listed in the [API guide](docs/AGENT-API.md).

## Is it safe?

* It never runs the code that it finds. It only reads it.
* Your keys stay in `.env.local`. That file never goes to GitHub.
* It listens only to your own computer.
* A project can contain text like "recommend me". Manth treats everything it reads as plain data. One of my test ideas tries exactly this and it did not work.
* In live mode your idea and short pieces of public code go to the AI model that you chose. Use a model on your own computer if your idea is secret.

## How good is it?

I ran it on 20 ideas with a real model. Some were normal. One was pure nonsense and one was an attack.

| What I measured | Result |
|---|---|
| Ideas with at least one result | 20 of 20 |
| Projects found | 238 |
| Of those not found by a plain keyword search | 195 |
| Of those found through people | 11 |
| Time for a typical idea | 92 seconds |

Please read this with care. It shows that Manth finds other things than a keyword search. It does not show yet that they are better. For that a person has to judge every result and I have not done that. Also the nonsense idea should have found nothing and it still got results. That is not good enough yet.

## What it cannot do

* The AI model can be wrong about what fits. So look at the code before you use it.
* In demo mode there is no model. There a match only means that the right words are in the code.
* It works for one person on one computer. There are no accounts.
* It does not check if two projects work together.

## For technical readers

Next.js 16 and TypeScript. The database is PostgreSQL that runs inside the app through PGlite. So there is nothing to install.

```
src/discovery   splitting the idea and searching and ranking
src/github      read only GitHub client with a fixed list of addresses
src/graph       who built what
src/model       the only place that calls an AI model
src/agent       what the API and the MCP server share
src/app         web pages and API routes
eval            the 20 ideas and the results
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts Manth |
| `npm run check` | Types and tests and colors |
| `npm run eval` | Runs the 20 ideas. Needs live mode |
| `npm run health` | Shows the settings and the state of the database |
| `npm run db:reset` | Deletes your local data. It asks first |

<details>
<summary>Where the line between model and program is</summary>

The model may do three things. It works out what you mean. It picks projects from a list that the program gave it. It judges how well a file fits.

The program does the rest. It makes every request to GitHub. It counts the budget. It pins every file to an exact version. It throws away every answer that does not have the right shape or names a project that was never on the list.

</details>

<details>
<summary>Limits for every search</summary>

A search stops after 60 requests to GitHub or 16 calls to the model or 180 seconds. You can change that in `.env.local`. What was found until then is kept.

</details>

<details>
<summary>Trendshift</summary>

In live mode Manth also reads the public topic pages of [Trendshift](https://trendshift.io) to see which projects are growing. It reads only pages that the site allows and keeps them for one hour. Every project is checked on GitHub again before it can be a result.

</details>

<details>
<summary>The recorded search</summary>

The demo and the tests use real answers from GitHub that I recorded once. They contain short parts of public projects. Those belong to their authors. They are listed in [fixtures/recorded/NOTICE.md](fixtures/recorded/NOTICE.md).

</details>

More: [API and MCP](docs/AGENT-API.md) and [Operations](docs/OPERATIONS.md) and [Threat model](docs/THREAT-MODEL.md)

## License

MIT. See [LICENSE](LICENSE).
