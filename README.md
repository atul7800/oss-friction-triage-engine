# OSS Friction & Triage Engine

A closed-loop triage system for open-source repositories. It ingests live activity from
public developer APIs, detects developer-friction signals with deterministic rules,
drafts a ready-to-send action message, and **waits for human approval** before
dispatching anything externally.

> Status: work in progress. Stage 1 (Sense) is built and can be tried in a temporary test view. Stages 2 to 5 are not built yet.

## What it does

| Stage | Description |
|---|---|
| **1. Sense** | Fetch and normalize PRs, issues and releases from the GitHub REST API, plus project facts (OpenSSF Scorecard, stars, forks) from deps.dev. Handles pagination, rate limits, missing timestamps, PR/issue separation and bot filtering. |
| **2. Detect** | Rule-based signals with configurable thresholds: **Maintainer Bottleneck**, **Silent Contributor Churn** and **Post-Release Regression**. |
| **3. Decide** | Score each signal and route it to a queue (High-Priority / Watchlist / Noise), showing the exact metric math behind every score. |
| **4. Draft** | Generate a structured action message (Slack nudge, contributor check-in, bug escalation brief) populated with real metrics, timestamps and GitHub links. |
| **5. Human-in-the-loop** | An operator inspects why each rule fired, tunes thresholds live, edits the draft, and chooses **Approve & Send**, **Snooze** or **Override**. Approve fires a real outbound webhook. |

## What works today (Stage 1)

- A server function (`api/github.js`) gets pull requests, issues and releases from GitHub and adds the secret token, so the token never reaches the browser. A second one (`api/depsdev.js`) gets stars, forks and the Scorecard from deps.dev.
- `src/pipeline/1-sense.js` loads up to 5 pages of 100 items for pull requests and for open issues, and the newest releases. It separates pull requests from issues, removes bots, joins each open pull request's comment count from the issues list, handles missing dates, and records how many days of history it loaded.
- Errors (repo not found, rate limit reached) show as clear messages. A missing deps.dev answer shows as "not available" and never stops a repo from loading.
- A temporary test view (`src/App.jsx`) shows what Stage 1 loaded for each repo, with a box to analyze any public `owner/repo`. The real screen comes with Stage 5.

## Design principles

- **Deterministic:** all detection, scoring and drafting is plain application code. No runtime LLM calls.
- **Explainable:** every score shows its inputs and formula.
- **Human approval required:** nothing leaves the system without an explicit operator action.

## Data sources

- GitHub REST API: `/repos/{owner}/{repo}/pulls`, `/issues`, `/releases`
- deps.dev API (v3alpha): `/projects/github.com%2F{owner}%2F{repo}`. The packages address (`/systems/{sys}/packages/{pkg}`) is not used, because no rule needs package data.

## Preloaded repositories

- `langchain-ai/langchain`: chosen to demonstrate Post-Release Regression (many bug-labelled issues)
- `pydantic/pydantic`: chosen to demonstrate Maintainer Bottleneck (merge time moving away from its baseline), with some Churn
- `vitejs/vite`: chosen to demonstrate Silent Contributor Churn (open PRs from repeat contributors waiting 10+ days)

These were picked after checking live data from the GitHub endpoints the app uses. Any public `owner/repo` can also be analyzed on demand.

## Known limitations

- **Limited history.** The app loads the newest 500 pull requests and the newest 500 open items from the issues list per repo (5 pages of 100, set in `src/config.js`). A very busy repo fills those pages quickly. ClickHouse, for example, covers only about 2 days. The app records how many days were loaded, and later rules are meant to show "limited history" instead of firing a signal when the data does not reach back far enough.
- **Comment counts.** The pull request list has no comment count, so it is joined from the issues list by number. If a pull request is not in the loaded issue pages, its count is "unknown" and never 0. The count only includes normal comments, not inline code-review comments.
- **Open issues only.** The brief's address is `issues?state=open`, so issues that were opened and closed already are not counted.
- **Closed pull requests.** Merge times need merged pull requests, but GitHub's pull request list cannot filter "merged only". Rejected pull requests therefore use some of the 500 slots.
- **Releases.** Repos that publish several packages (for example langchain and vite) list releases of each package together, and pre-releases are not separated.
- **Repo names.** Names that start with a dot (for example `.github`) are not accepted.
- **Contributor role.** GitHub's `author_association` value `CONTRIBUTOR` can include staff who are not members of the organization. One repo showed a "contributor" with 82 merged PRs. The app does not try to correct for this.
- **Scorecard.** Some repos have no OpenSSF Scorecard on deps.dev (for example fastapi). The app shows "not available".

## Getting started

### Requirements
- Node.js 18+
- A GitHub Personal Access Token. Without a token GitHub allows only 60 requests/hour, which is too few (loading the three preloaded repos takes about 33 requests).
  Create a fine-grained token in GitHub under Settings, Developer settings, Personal access tokens. Choose "Public repositories (read-only)" and no extra permissions.

### Run locally
```bash
npm install
cp .env.example .env.local   # then paste your token after GITHUB_TOKEN=
npx vercel dev
```

Open `http://localhost:3000`.

In `.env.local` the line must look like `GITHUB_TOKEN=your_token`, with no spaces and no quotes. `.env.local` is ignored by git. `vercel dev` reads it only when it starts, so restart it after you change the file.

`vercel dev` runs the React app and the `/api` functions together, so the GitHub proxy and webhook sender work locally.
The first run asks you to log in to Vercel and link the project; follow the prompts.

`npm run dev` also works, but it starts only the frontend. The `/api` calls will fail.

On Windows, `vercel dev` can fail with a symlink permission error (`EPERM`). Turn on Developer Mode in Windows settings, or run the terminal as Administrator, then try again.

### Deploy to Vercel
1. In the Vercel dashboard, choose **Add New**, then **Project**, and import this GitHub repo.
2. Leave the defaults (Vercel detects Vite). Under **Environment Variables**, add `GITHUB_TOKEN` with your token.
3. Deploy. Later pushes to `main` redeploy automatically.

The token lives only on the server (`api/github.js`). It is never sent to the browser.

## Next steps (not built)

These are useful but are not part of the brief, so they are not built:

- Check exactly who replied to each pull request (one extra request per item), instead of using the comment count.
- Load more history for very busy repos.
- Use GitHub's Search API to list only merged pull requests.
- Use the deps.dev packages address for package release data.

## Documentation

- `ARCHITECTURE.md`: data pipeline, signal formulas, API edge cases, workflow and control design, trade-offs and next steps _(headings only for now)_

## Live demo

_Link will be added after deployment._
