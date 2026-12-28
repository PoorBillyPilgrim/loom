## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for PoorBillyPilgrim/loom, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Outside APIs

Read `docs/spotify-api.md` before writing code that calls Spotify.

Read `docs/listenbrainz-api.md` before writing code that calls ListenBrainz.

Read `docs/ollama-api.md` before writing code that calls Ollama.

Read `docs/musicbrainz-api.md` before writing code that calls MusicBrainz.

## Branches and pull requests

Work on issues in a branch named `<prefix>/<short-topic>`, e.g. `feat/link-listenbrainz`. The prefix sets the pull request's label, and the label sets its section in the release notes (`.github/labeler.yml`, `.github/release.yml`):

- `feat/`: new behavior a listener can see
- `fix/`: bug fixes
- `docs/`: ADRs, glossary and other docs only
- `chore/`: tooling, config and dependencies

Dependabot opens its own pull requests with the `dependencies` label, which puts them under Dependencies in the release notes. CI (`.github/workflows/ci.yml`) must pass before a pull request merges.

Group issues that make one coherent change into one branch and pull request, with a `Closes #N` line per issue. Changes reach `main` by merging the pull request, since release notes only list merged pull requests. Write the pull request title as its release-note line. Add the `breaking` label by hand when a change drops or reinterprets stored data, or needs a re-import or reconnect.

## Planning

Tasks and tickets in this repo don't need to stay near ~200 changed lines (overrides the global rule). Size them by what makes one coherent, testable slice.
