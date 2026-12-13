# OSS Friction & Triage Engine

**Live app:** https://oss-friction-triage-engine.vercel.app/

A triage tool for open-source repositories. It loads live data from GitHub and deps.dev, finds three kinds of
developer friction with fixed rules (no AI), scores them, writes a ready-to-send message for each one, and
**waits for a person to approve** before it sends anything.

It opens with three repos already loaded: `langchain-ai/langchain`, `pydantic/pydantic` and `vitejs/vite`. You
can type any other public `owner/repo` into the box at the top.

## What it does

| Stage | What happens |
|---|---|
| **1. Sense** | Loads PRs, open issues and releases from the GitHub REST API, and stars, forks and the OpenSSF Scorecard from deps.dev. Handles pages, rate limits, missing dates, PRs mixed into the issues list, and bots. |
| **2. Detect** | Three rules with limits you can change: **Maintainer Bottleneck** (the team got slow at accepting PRs), **Silent Contributor Churn** (a repeat helper has waited more than 7 days with no reply), **Post-Release Regression** (bug reports jumped after a new version). |
| **3. Decide** | Gives each problem a score from 0 to 100 and puts it in a queue: High, Medium or Low (the brief's "Noise"). The exact maths of every score is shown. |
| **4. Draft** | Writes a message for each problem (a Slack nudge, a check-in, or a bug alert) with the real numbers, dates and GitHub links. |
| **5. Approve** | The operator sees why each rule fired, changes the limits and sees the queues update, edits the message, and clicks **Approve**, **Snooze** or **Override**. Approve sends a real webhook (for example to webhook.site or Slack) and marks the item as sent. |

Example from the brief: a helper with 4 accepted PRs opened a PR 10 days ago and got no reply. The app scores it 63
and puts it in **High**. How 63 is worked out, step by step, is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Try it

1. Open the live app. The three repos load by themselves.
2. Click a problem in the High queue. Read why it was found and the maths of its score.
3. Open https://webhook.site and copy your own test address.
4. Paste it into the webhook field at the top, edit the message if you like, and click **Approve**.
5. The message arrives on webhook.site. The problem moves to the Done list as "sent", and stays "sent" after a
   reload.

## Design principles

- **No AI at run time:** finding, scoring and writing messages is plain code and templates. The same data always
  gives the same result.
- **Explainable:** every score shows its numbers and its formula.
- **A person decides:** nothing leaves the app without a click on Approve.

## Data sources

- GitHub REST API: `/repos/{owner}/{repo}/pulls?state=all`, `/issues?state=open`, `/releases`
- deps.dev API (v3alpha): `/projects/github.com%2F{owner}%2F{repo}` for stars, forks and the OpenSSF Scorecard.

### Why the deps.dev package address is not used

The brief lists a second deps.dev address, `/systems/{sys}/packages/{pkg}`. It gives facts about a **package**: the
thing people download and install, for example `vite` from npm or `pydantic` from PyPI. We decided not to use it:

1. **No rule needs it.** The release rule needs the release date, and GitHub's release list already gives it.
2. **A repo name does not tell us the package name.** For example, `langchain-ai/langchain` publishes many
   packages (`langchain`, `langchain-core`, `langchain-openai` and more). We would need a hand-written list for
   every repo, and a repo typed into the box would have none.
3. **More requests and more ways to fail**, with nothing new to show on the screen.

## Preloaded repositories

- `langchain-ai/langchain`: chosen to show Post-Release Regression (many bug-labelled issues).
- `pydantic/pydantic`: chosen to show Maintainer Bottleneck (merge time moving away from its normal speed), with
  some Churn.
- `vitejs/vite`: chosen to show Silent Contributor Churn (open PRs from repeat contributors waiting 10+ days).

These were picked after checking live data. Live data changes every day, so the exact problems you see will
differ.

## Run it on your computer

### What you need

- Node.js 18 or newer.
- A GitHub token. Without one, GitHub allows only 60 requests an hour, and loading the three repos takes about 33.
  To make one: GitHub, Settings, Developer settings, Personal access tokens, **Fine-grained tokens**. Choose
  "Public repositories (read-only)" and no other permissions.
- A free Vercel account. `vercel dev` asks you to log in the first time.

### Steps

```bash
git clone https://github.com/atul7800/oss-friction-triage-engine.git
cd oss-friction-triage-engine
npm install
cp .env.example .env.local
```

Open `.env.local` and paste your token after `GITHUB_TOKEN=`. The line must look like `GITHUB_TOKEN=your_token`,
with no spaces and no quotes. Git ignores `.env.local`, so the token is never committed.

```bash
npx vercel dev
```

The first time, it asks you to log in to Vercel and to link the project. Follow the questions. Then open
http://localhost:3000.

Good to know:

- `vercel dev` runs the page **and** the server functions in `api/`. `npm run dev` runs only the page, so every
  data request fails.
- `vercel dev` reads `.env.local` only when it starts. Restart it after you change the file.
- On Windows, `vercel dev` can fail with a symlink permission error (`EPERM`). Turn on Developer Mode in Windows
  settings, or run the terminal as Administrator, then try again.

## Deploy to Vercel

1. Make a separate GitHub token for the live site (same steps as above). If it ever leaks, you turn off only that
   one.
2. In the Vercel dashboard choose **Add New**, then **Project**, and import this GitHub repo. Leave the build
   settings as they are: Vercel sees that it is a Vite app.
3. Under **Environment Variables**, add `GITHUB_TOKEN` with the token as its value.
4. Click **Deploy**. Every later push to `main` goes online by itself.

The token is kept only on the server (`api/github.js`). It is never sent to the browser.

## Known limits

1. **The author's own comments count as a reply.** If a helper writes "any news?" on their own PR, its comment
   count is 1 and the waiting rule no longer sees it as ignored.
2. **Open issues only.** The brief's address asks only for open issues. Bugs that were reported and already closed
   are not counted, so "bug reports before a release" can look smaller than it was.
3. **Former staff can look like outside helpers.** Anyone with 2 or more accepted PRs that we can see, and no
   maintainer role, counts as a repeat contributor.
4. **One person can make many signals.** A helper with 3 ignored PRs gives 3 signals, not 1.
5. **The status is saved in one browser only** (localStorage). Another computer, or a private window, does not
   see "sent" or "snoozed".
6. **Limited history in very busy repos.** We load at most 500 PRs and 500 open issues per repo (5 pages of 100).
   For ClickHouse that covers only about 2 days, so the rules show "limited history" instead of firing.
7. **Rejected PRs use space.** GitHub's PR list cannot give "accepted PRs only", so rejected PRs take some of the
   500 places.
8. **The slow-team rule can miss PRs** that were opened long ago but accepted recently, because GitHub lists PRs
   by the day they were opened. This can only hide a problem, never invent one.
9. **A changed id counts as a new problem.** If a PR is closed and opened again with a new number, the app treats
   it as new.
10. **Some repos have no Scorecard** on deps.dev (for example fastapi). The app shows "not available".
11. **One shared token on the live site.** One visit uses about 33 requests, and the token allows 5,000 an hour.
    5,000 ÷ 33 = about 151 visits an hour. After that, the app shows "rate limit reached" with the time when it
    works again.
12. **Changed limits are not saved.** After a reload they come back from `src/config.js`.
13. **Repo names that start with a dot** (like `.github`) are not accepted.

## Next steps (not built)

These are useful, but the brief does not ask for them:

- A shared database for the status, so a team sees the same queue.
- Check exactly who replied to each PR (one extra request per item), instead of using the comment count.
- Use GitHub's Search API to list only accepted PRs, and load more history for very busy repos.
- Keep GitHub answers on the server for a few minutes, so many visitors share one answer.
- Use the deps.dev package address to compare GitHub releases with package publish dates.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): the flow picture, the data pipeline, the formula of each rule with a worked
  example, the API edge cases we handle, what is automatic and what needs a person, the trade-offs, and where to
  change what.
