// This file is a small SERVER function. It runs on Vercel's computers, not inside the user's browser.
// The browser asks this function for GitHub data, and this function asks GitHub for it. We need this
// middleman because GitHub requires our secret token, and a secret kept in the browser can be stolen.
// It is used by Stage 1 (Sense), which collects the data.

export default async function handler(req, res) {
  // "req" is the request that arrived (the question), and "res" is the response we send back (the answer).
  // A request has a "method" that says what the sender wants. GET means "please give me some data".
  // POST would mean "please change something". We only ever read data, so we refuse everything except GET.
  // Status 405 is the standard number for "this method is not allowed".
  if (req.method !== "GET") {
    res.status(405).json({ error: "Only GET is allowed." });
    return;
  }

  // The browser puts its wishes in the address, after a "?". Example: ?owner=vitejs&repo=vite&kind=pulls
  // That part is called the "query". Here, owner = who owns the repo, repo = the repo's name,
  // and kind = which list we want (pulls, issues or releases).
  const { owner, repo, kind } = req.query;

  // Anyone can type anything into the repo box, so we check the text before we use it.
  // owner and repo: only letters, digits, dot, dash and underscore (that is what the pattern below allows).
  // kind: must be one of the three lists. Without these checks, someone could trick our server into
  // calling other GitHub addresses with our token. A bad request gets status 400.
  const safeName = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
  const okKinds = ["pulls", "issues", "releases"];
  if (!safeName.test(owner || "") || !safeName.test(repo || "") || !okKinds.includes(kind)) {
    res.status(400).json({ error: "Bad request: need owner, repo and kind (pulls, issues or releases)." });
    return;
  }

  // A big project can have thousands of pull requests. GitHub will not send them all in one answer,
  // because that would be too slow and too large. It sends them in "pages" (like pages of a book),
  // so we must say which page we want. If the page number is missing or makes no sense (such as "abc" or -4),
  // we use page 1.
  let page = Number(req.query.page);
  if (!page || page < 1) {
    page = 1;
  }

  // perPage is how many items one page holds. GitHub allows at most 100, so any other value becomes 100.
  let perPage = Number(req.query.perPage);
  if (!perPage || perPage < 1 || perPage > 100) {
    perPage = 100;
  }

  // Now we build the GitHub address to call. The brief names the two lists, and each needs a "filter":
  //   pulls  -> state=all  means every pull request, open or closed. We need closed ones too, because the
  //                        merge times of finished pull requests tell us how fast the maintainers are.
  //   issues -> state=open means only open issues. (GitHub also puts open pull requests in this list.)
  // The releases list needs no filter.
  let filter = "";
  if (kind === "pulls") {
    filter = "state=all&";
  }
  if (kind === "issues") {
    filter = "state=open&";
  }
  const url = `https://api.github.com/repos/${owner}/${repo}/${kind}?${filter}per_page=${perPage}&page=${page}`;

  // User-Agent: this is the name of the program that is calling. Every browser and every program sends
  // one, so the website knows who is knocking. GitHub uses it to tell callers apart and to contact or
  // block a caller that misbehaves. GitHub REFUSES any request without a User-Agent, so we must send it.
  // We use our project's name.
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "oss-friction-triage-engine",
  };

  // The token is a secret key. Think of it as a password for programs instead of people.
  // GitHub limits how many requests one caller may make per hour (the "rate limit"), to stop abuse.
  // An anonymous caller (no token) gets only 60 requests per hour, which is far too few for us.
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
  }

  // Call GitHub. If the internet or GitHub is down, we send back a clear message (status 502).
  let response;
  try {
    response = await fetch(url, { headers });
  } catch (error) {
    res.status(502).json({ error: "Could not reach GitHub." });
    return;
  }

  // Case 1: everything worked. We pass GitHub's data on to the browser.
  if (response.ok) {
    const data = await response.json();
    res.status(200).json(data);
    return;
  }

  // Case 2: GitHub says 404, "not found". The person probably mistyped the repo name.
  // GitHub also answers 404 for private repos, because it hides that they exist.
  if (response.status === 404) {
    res.status(404).json({ error: "Repo not found: " + owner + "/" + repo });
    return;
  }

  // Case 3: we used up our requests for this hour. GitHub shows this with status 403 or 429, plus a note
  // that says 0 requests remain. Another note says when the limit resets. That time comes as a plain number
  // (seconds since the year 1970), so we turn it into a normal clock time. We show it so the person
  // knows when to try again.
  const remaining = response.headers.get("x-ratelimit-remaining");
  if ((response.status === 403 || response.status === 429) && remaining === "0") {
    const resetTime = new Date(Number(response.headers.get("x-ratelimit-reset")) * 1000);
    const resetText = resetTime.toISOString().slice(11, 16) + " UTC";
    res.status(429).json({ error: "GitHub rate limit reached. Try again after " + resetText + "." });
    return;
  }

  // Case 4: anything else went wrong. We do not try to guess why. We say that GitHub gave an error
  // and show its status number, so a person can look it up.
  res.status(502).json({ error: "GitHub returned an error (status " + response.status + ")." });
}
