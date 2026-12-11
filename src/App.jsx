// Top-level page. Will wire the pipeline (stages 1-5) to the UI components.
// For now it is a placeholder that lists the preloaded repos.

import { config } from "./config.js";

export default function App() {
  return (
    <main>
      <h1>OSS Friction &amp; Triage Engine</h1>
      <p>Setup complete. Pipeline and control plane are not built yet.</p>
      <h2>Preloaded repos</h2>
      <ul>
        {config.repos.map((repo) => (
          <li key={repo}>{repo}</li>
        ))}
      </ul>
    </main>
  );
}
