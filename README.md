# OSS Friction & Triage Engine

A closed-loop triage system for open-source repositories. It ingests live activity from
public developer APIs, detects developer-friction signals with deterministic rules,
drafts a ready-to-send action message, and **waits for human approval** before
dispatching anything externally.

> Status: ðŸš§ Work in progress (project scaffold only)

## What it does

| Stage | Description |
|---|---|
| **1. Sense** | Fetch and normalize PRs, issues and releases from the GitHub REST API, plus project health data (OpenSSF Scorecard, package releases) from deps.dev. Handles pagination, rate limits, missing timestamps, PR/issue separation and bot filtering. |
| **2. Detect** | Rule-based signals with configurable thresholds: **Maintainer Bottleneck**, **Silent Contributor Churn** and **Post-Release Regression**. |
| **3. Decide** | Score each signal and route it to a queue (High-Priority / Watchlist / Noise), showing the exact metric math behind every score. |
| **4. Draft** | Generate a structured action message (Slack nudge, contributor check-in, bug escalation brief) populated with real metrics, timestamps and GitHub links. |
| **5. Human-in-the-loop** | An operator inspects why each rule fired, tunes thresholds live, edits the draft, and chooses **Approve & Send**, **Snooze** or **Override**. Approve fires a real outbound webhook. |

## Design principles

- **Deterministic:** all detection, scoring and drafting is plain application code. No runtime LLM calls.
- **Explainable:** every score shows its inputs and formula.
- **Human approval required:** nothing leaves the system without an explicit operator action.

## Data sources

- GitHub REST API: `/repos/{owner}/{repo}/pulls`, `/issues`, `/releases`
- deps.dev API (v3alpha): `/projects/github.com%2F{owner}%2F{repo}`, `/systems/{sys}/packages/{pkg}`

## Preloaded repositories

- `langchain-ai/langchain`: chosen to demonstrate Post-Release Regression (many bug-labelled issues)
- `pydantic/pydantic`: chosen to demonstrate Maintainer Bottleneck (merge time moving away from its baseline), with some Churn
- `vitejs/vite`: chosen to demonstrate Silent Contributor Churn (open PRs from repeat contributors waiting 10+ days)

These were picked after checking live data from the GitHub endpoints the app uses. Any public `owner/repo` can also be analyzed on demand.

## Known limitations

- GitHub's `author_association` value `CONTRIBUTOR` can include staff who are not members of the organization. One repo showed a "contributor" with 82 merged PRs. The app does not try to correct for this.

## Getting started

### Requirements
- Node.js 18+
- A GitHub Personal Access Token (no extra scopes needed for public repos). Without a token GitHub allows only 60 requests/hour, which is too few.

### Run locally
```bash
npm install
cp .env.example .env.local   # then paste your token after GITHUB_TOKEN=
npx vercel dev
```

`vercel dev` runs the React app and the `/api` functions together, so the GitHub proxy and webhook sender work locally.
The first run asks you to log in to Vercel and link the project; follow the prompts.

`npm run dev` also works, but it starts only the frontend. The `/api` calls will fail.

### Deploy to Vercel
1. In the Vercel dashboard, choose **Add New â†’ Project** and import this GitHub repo.
2. Leave the defaults (Vercel detects Vite). Under **Environment Variables**, add `GITHUB_TOKEN` with your token.
3. Deploy. Later pushes to `main` redeploy automatically.

The token lives only on the server (`api/github.js`). It is never sent to the browser.

## Documentation

- `ARCHITECTURE.md`: data pipeline, signal formulas, API edge cases, workflow and control design, trade-offs and next steps _(headings only for now)_

## Live demo

_Link will be added after deployment._
