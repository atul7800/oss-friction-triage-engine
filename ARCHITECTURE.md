# Architecture

This page explains how the app works inside: how the data flows, how each rule decides, which API problems we
handle, what the app does by itself and what needs a person, and what we would build next.

One example runs through the whole page. It is based on the example in the brief:

> **Sam** has had 4 pull requests (PRs) accepted in `vitejs/vite`. Sam opened PR #123 on 2 December. Today is
> 12 December. Nobody has replied. Our waiting limit is 7 days.

## In one minute

- **What it does:** loads live data for 3 repos from GitHub and deps.dev, finds three kinds of problems with fixed rules, scores each one from 0 to 100, sorts them into High, Medium and Low, and writes a ready-to-send message for each.
- **Pipeline:** Sense (load and clean) → Detect (3 rules) → Decide (score and queue) → Draft (message) → Approve (a person decides).
- **Rules:** the team got slow (recent median time to accept a PR is 2 times its normal or more); a helper is ignored (repeat contributor, still open, 0 comments, more than 7 days); a new version broke something (bug reports per day after a release are 2 times the rate before or more).
- **Score:** how far past its limit. The brief's example (4 accepted PRs, 10 days with no reply) scores 63, which is High.
- **No AI at run time:** every result comes from plain code, so the same data always gives the same result.
- **A person decides:** the app never sends anything by itself. Only a click on Approve sends the webhook.
- **Main trade-offs:** the status is saved in one browser only, at most 500 PRs and 500 issues are loaded per repo, and the live site shares one GitHub token.

The details of each part are below.

## Words used on this page

| Word | Meaning |
|---|---|
| Signal | One problem that a rule found, with its numbers. Example: "Sam has waited 10 days for a reply on PR #123." |
| Note | A short message when a rule cannot give an answer, for example "limited history". It is never treated as a problem. |
| Limit | The number where a rule says "this is now a problem". Example: 7 days of waiting. All limits live in `src/config.js`. |
| Median | The middle number of a sorted list. For 2, 3 and 100 the median is 3. One very large number does not pull it up, unlike an average. |
| Score | A number from 0 to 100 that says how bad a signal is. |
| Queue | High, Medium or Low. The score alone decides the queue. |
| Webhook address | A web address that receives a message, for example a Slack channel or a test address from webhook.site. |
| Server function | A small piece of code that runs on Vercel, not in the browser. Our three are in the `api/` folder. |

## Flow diagram

```mermaid
flowchart TD
    A["GitHub and deps.dev<br/>(live data)"] --> B["Our server functions<br/>add the secret token"]
    B --> C["1. Sense<br/>clean the data, remove bots"]
    C --> D["2. Detect<br/>three rules find problems"]
    D --> E["3. Decide<br/>score 0 to 100, queue"]
    E --> F["4. Draft<br/>write the message"]
    F --> G["Screen: High, Medium, Low queues"]
    G --> H{"A person decides"}
    H -->|Approve| I["Send to the webhook address<br/>(Slack or webhook.site)"]
    H -->|Snooze or Override| J["Saved in the browser"]
    I --> J
```

Stages 1 to 4 run by themselves. Nothing leaves the app until a person clicks **Approve**.

## Data pipeline (Sense → Detect → Decide → Draft → Approve)

Each stage is one file in `src/pipeline/`. Each stage gets the result of the stage before it, and adds to it.

### 1. Sense (`1-sense.js`)

**Why:** GitHub's raw answers are long, mixed and messy. The rules need one clean list.

**What:** for each repo, it loads up to 5 pages of 100 PRs, up to 5 pages of 100 open items from the issues list,
and the newest 50 releases. It also loads stars, forks and the OpenSSF Scorecard (a safety score) from deps.dev.
Then it cleans the data: it separates PRs from issues, removes bots, fills in safe values for missing dates, joins
each open PR's comment count, and records how many days back the data goes.

**Sam:** after this stage, PR #123 is one clean item: author `sam`, role `CONTRIBUTOR`, opened 2 December, state
open, 0 comments. Sam's 4 older PRs are in the same list, each marked as merged (accepted).

### 2. Detect (`2-detect.js`)

**Why:** a list is not an answer. Each rule asks a fixed list of yes/no questions, the same way every time, with
no AI.

**What:** three rules, one function each (formulas below). When every answer is yes, the rule makes a signal.
When it cannot answer, it makes a note.

**Sam:** the waiting rule asks five questions about PR #123. All five answers are yes, so it makes a signal.

### 3. Decide (`3-decide.js`)

**Why:** the operator cannot read everything. One score puts the worst problems first.

**What:** it gives each signal a score from 0 to 100, writes the working as text so a person can check it, and
puts the signal in a queue: High (60 or more), Medium (30 to 59) or Low (under 30). Low is the brief's "Noise".

**Sam:** 63 points, so High. The full working is in the next section.

### 4. Draft (`4-draft.js`)

**Why:** the operator should not write each message from nothing.

**What:** one fill-in-the-blanks template for each rule. The blanks get the real numbers, dates and GitHub links.

**Sam:** "sam (4 accepted PRs before) opened PR #123 on 2026-12-02. It has waited 10 days with no reply (our limit
is 7). Link: https://github.com/vitejs/vite/pull/123. Can someone take a look?"

### 5. Approve (`5-approve.js`, `api/send-webhook.js`, the screen in `src/components/`)

**Why:** the brief says a person must decide before anything leaves the app.

**What:** the operator opens a signal, reads why the rule fired and the maths, can edit the message, and clicks
**Approve** (send), **Snooze** (hide for 7 days) or **Override** (dismiss). Approve asks our server function to
send the message. Only when the send works does the status become "sent". The status and the edited message are
saved in the browser, so they survive a reload.

**Sam:** Priya pastes her webhook.site address and clicks Approve. The message arrives. Sam's signal moves to the
Done list with status "sent". After a reload it is still "sent", so it is never sent twice.

## Signal formulas

### How the score works (all three rules)

**Why one shared method:** the three rules measure different things: "times slower", days, and bug reports per
day. You cannot put those in one list. So each rule's number is turned into the same kind of number: how far it is
past its own limit.

**The formula, in words:**

1. **Full-score point:** a number of times the limit where the score reaches 100. It is 2 times for the waiting
   rule, and 5 times for the other two rules.
2. **Room:** the distance from the limit (0 points) to the full-score point (100 points).
   Room = limit × (full-score point − 1).
3. **Score:** (measured − limit) ÷ room × 100, rounded to a whole number.
4. **Waiting rule only:** add 5 extra points for each earlier accepted PR, at most 25. A proven helper is a bigger
   loss, but the waiting time always counts more.
5. The score never goes above 100.

**Why the waiting rule reaches 100 sooner (2 times, not 5):** the brief's own example (4 accepted PRs, 10 days
with no reply) must be High. With 5 it scored 31 (Medium). With 2 it scores 63 (High).

### Rule 1: Maintainer Bottleneck (the team got slow)

**Why:** if reviewers get slow, helpers wait longer and may give up. Every repo has its own normal speed, so we
compare each repo only with itself.

**Questions:**

1. For each accepted PR opened by an outsider (not OWNER, MEMBER or COLLABORATOR), how many hours from opened to
   accepted?
2. Normal speed = the median of PRs accepted 15 to 56 days ago. Recent speed = the median of PRs accepted in the
   last 14 days.
3. Is recent at least 2 times normal?

**Notes instead of signals:** fewer than 5 recent or 10 older accepted PRs ("not enough accepted PRs"), or the
data does not reach back 56 days ("limited history").

**Example, worked step by step:**

1. Normal speed: 20 hours. Recent speed: 70 hours.
2. 70 ÷ 20 = 3.5. The team is 3.5 times slower. The limit is 2 times. 3.5 is 2 or more, so it is a problem.
3. Full-score point: 5 × 2 = 10 times. Room: 2 × (5 − 1) = 8.
4. Past the limit: 3.5 − 2 = 1.5.
5. 1.5 ÷ 8 = 0.1875. 0.1875 × 100 = 18.75, rounded to **19**. 19 is under 30, so **Low**.

### Rule 2: Silent Contributor Churn (a helper is being ignored)

**Why:** a person who helped before and now gets no reply may stop helping.

**Questions (all five must be yes):**

1. Is the author a repeat contributor? They need at least 2 accepted PRs that we can see in the loaded data.
2. Is the author an outsider, not a maintainer?
3. Is the PR or issue still open?
4. Does it have 0 comments?
5. Has it waited more than 7 full days? (Items that waited more than 60 days are skipped and counted in a note as
   "already abandoned", because a friendly check-in is too late for them.)

**Sam's example, worked step by step:**

1. Sam waited from 2 December to 12 December: 10 days. The limit is 7. 10 is more than 7, so it is a problem.
2. Full-score point: 2 × 7 = 14 days. Room: 7 × (2 − 1) = 7 days.
3. Past the limit: 10 − 7 = 3 days.
4. 3 ÷ 7 = 0.4286. 0.4286 × 100 = 42.86, rounded to 43.
5. Extra points: 4 accepted PRs × 5 = 20. (The cap is 25, so 20 stays 20.)
6. 43 + 20 = **63**. 63 is 60 or more, so **High**.

### Rule 3: Post-Release Regression (a new version broke something)

**Why:** when a new version breaks something, many bug reports arrive within a few days.

**Questions:**

1. Which release is "the new version"? The newest release that is not a pre-release (test version), whose tag
   matches the main product's pattern (so add-ons like `create-vite@9.3.3` are skipped), from the newest version
   line (so a `v1.10.27` fix next to `v2.14.3` is skipped).
2. A bug report is an open issue with a label that contains the word "bug".
3. Bug reports per day in the 28 days before the release. If there were 0, we count 1, so we can still divide.
4. Bug reports per day in the 7 days after (or until today, if the release is newer).
5. Is "after" at least 2 times "before", and are there at least 3 bug reports after?

**Notes instead of signals:** the release is less than 1 day old ("release too new"), or the data does not reach
28 days before the release ("limited history").

**Example, worked step by step:**

1. Before: 28 bug reports in 28 days. 28 ÷ 28 = 1 a day. After: 21 bug reports in 7 days. 21 ÷ 7 = 3 a day.
2. The limit is 2 times "before": 2 × 1 = 2 a day. 3 is 2 or more, and 21 is at least 3, so it is a problem.
3. Full-score point: 5 × 2 = 10 a day. Room: 2 × (5 − 1) = 8.
4. Past the limit: 3 − 2 = 1.
5. 1 ÷ 8 = 0.125. 0.125 × 100 = 12.5, rounded to **13**. 13 is under 30, so **Low**.

### Which numbers come from the brief, and which are our choices

| Part | Where it comes from |
|---|---|
| Three rules, a score, queues, the maths shown, no AI | The brief |
| The 7-day waiting limit | The brief ("> 7 days") |
| "Percent past the limit" as the shared score | Our design choice (reasons above) |
| Full-score point 2 (waiting) and 5 (others) | Chosen on real data, so the queues spread out and the brief's example is High |
| 5 extra points per accepted PR, at most 25 | Our judgment call, a starting value |
| Queue cutoffs 60 and 30 | Our judgment call, starting values |
| 14 / 56 days, 7 / 28 days, 2 times | Our starting values. All can be changed on the screen. |

## API edge cases handled

An edge case is an unusual situation that can break the app if nobody plans for it.

| Case | What could go wrong | What we do |
|---|---|---|
| GitHub sends data in pages of 100 | We would only see the first 100 items | We load up to 5 pages for PRs and for issues (`config.github.maxPages`). |
| Rate limit reached | The app breaks with no reason given | A clear message with the time when it works again. |
| Repo does not exist, or a bad name | A confusing error | "Repo not found: owner/repo". The server also checks the name before calling GitHub. |
| GitHub's issues list also contains PRs | PRs counted as issues | An item with a `pull_request` field is a PR, so we separate them. |
| Bots, like dependabot | Bots look like ignored helpers | Removed by account type and by name (`config.bots`), ignoring capitals. |
| A missing date | A crash, or wrong day counts | A safe default value. |
| PR list has no comment count | We cannot tell if a PR was answered | The count is joined from the issues list by PR number. If it is not there, it is "unknown", never 0. Unknown items are skipped and counted in a note. |
| Older open PRs not in the newest 500 | The longest waits are missed | Open PRs found in the issues list are checked too. |
| Not enough history (very busy repos) | A rule fires on half the data | A "limited history" note instead of a signal. |
| Releases of add-ons and old version lines | The wrong release is blamed | Main-product pattern and newest version line only (Rule 3). |
| deps.dev has no answer | The repo fails to load | "Not available", and the repo still loads. |
| A deleted GitHub account | A crash | The item is skipped. |
| Webhook: a bad or private address | Our server is used to reach private places | Only `https://`, no private or local addresses, checked after looking up the name. |
| Webhook: a huge message or a slow receiver | Abuse, or a stuck button | At most 4,000 characters, and we wait at most 10 seconds. |
| Double-click on Approve | The message is sent twice | The button is disabled while a send is running. |

## Automated filtering vs. mandatory human approval

**Why this split matters:** the app may decide what to *show*, but only a person may decide what to *send*. A sent
message cannot be taken back.

| The app does it alone | A person must do it |
|---|---|
| Load data from GitHub and deps.dev | Click **Approve**, the only way a message leaves the app |
| Remove bots | **Snooze** a signal for 7 days |
| Run the three rules | **Override** (dismiss) a signal |
| Score and sort into queues | **Restore** a snoozed or overridden signal |
| Write the message | Edit the message |
| Skip items it is unsure about, with a note | Change the limits and see the result at once |
| Bring a snoozed signal back after 7 days | Paste the webhook address |

The app never sends by itself, even for a High signal. Approve stays disabled until a webhook address is entered.

## Trade-offs and next steps

A trade-off is a choice where we gained one thing and gave up another.

| What we chose | What we gained | What we gave up |
|---|---|---|
| Status saved in the browser (localStorage), not a database | Nothing to set up or pay for | Another person or computer does not see your status |
| At most 500 PRs and 500 issues per repo | Loading stays fast and uses few GitHub requests | Very busy repos (ClickHouse) cover only about 2 days |
| Comment count from the issues list | No extra request for each PR | The author's own comments also count as a reply |
| One shared token on the live site | Visitors need no token of their own | About 151 visits an hour use it up (33 requests a visit, 5,000 allowed an hour) |
| One simple score for all rules | Easy to check by hand | All three problems count as equally urgent at the same percent |
| deps.dev project address only | Works for any typed repo, no package list to keep | No package release data (see the README) |
| Changed limits are not saved | Every reviewer starts from the same values | Limits reset on reload |

**Next steps:**

1. A shared database for the status, so a team sees the same queue.
2. Check exactly who replied to each PR (one extra request per item), so the author's own comments do not count.
3. Use GitHub's Search API to list only accepted PRs and load more history.
4. Group several signals from the same person into one.
5. Keep GitHub answers for a few minutes on the server, so many visitors share one answer.
6. Compare GitHub releases with deps.dev package publish dates.
7. Check the score against real outcomes: did ignored helpers really stop helping?

## Where to change what

| I want to change... | Go to... |
|---|---|
| The repos that load on start | `src/config.js`, `repos` |
| How many pages or releases we load | `src/config.js`, `github` |
| The bot names | `src/config.js`, `bots` |
| The waiting limit (7 days) or the extra points | `src/config.js`, `rules.churn` |
| The slow-team limits | `src/config.js`, `rules.bottleneck` |
| The bug-jump limits, or which release tags count | `src/config.js`, `rules.regression` |
| The full-score point | `src/config.js`, `rules.score.fullScoreAt` (and `rules.churn.fullScoreAt` for the waiting rule) |
| The queue cutoffs (60 and 30) | `src/config.js`, `rules.queues` |
| Snooze days, message length, send waiting time | `src/config.js`, `approve` |
| How a rule decides | `src/pipeline/2-detect.js` |
| How the score is worked out | `src/pipeline/3-decide.js` |
| The words of a message | `src/pipeline/4-draft.js` |
| Approve, Snooze, Override, and what is saved | `src/pipeline/5-approve.js` |
| How the message is sent, and the safety checks | `api/send-webhook.js` |
| How GitHub is called, and the error messages | `api/github.js` |
| A part of the screen | `src/components/` (one file per part) |
