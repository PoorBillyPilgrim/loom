# Catch up through the listens endpoint, not exports

ADRs 0010 and 0011 had Loom run a ListenBrainz export each month to pick up late plays, late MusicBrainz matches and deletions. Instead, a monthly Catch-up re-reads a bounded window of the Listener's listens with `GET /1/user/{user_name}/listens` and replaces Loom's ListenBrainz Listens in it. ListenBrainz asks for this: "Do not scrape or paginate through the user's entire history using the listens endpoint. Use that endpoint for recent listens, bounded queries, and incremental updates after importing an export." Exports are for a user's entire history.

- The window starts two weeks before the last Catch-up started, so every Listen is checked again at least two weeks after it was played, even after months away. The first starts at the end of the Streaming History's period, or at linking without one. It never starts before the end of the Streaming History's period, and it reaches up to now.
- A due Catch-up takes the place of that visit's fetch, since it reads everything a fetch would.
- Nothing is updated or removed until the whole window is read. A partial read only adds new Listens, as a fetch would.

## Considered Options

- **Monthly export from the Streaming History's last play** (ADR 0011). Rejected: an export covers a period ListenBrainz says to read through the listens endpoint, and it needs a request, polling across visits, a ZIP download and deleting the export afterwards.
- **A fixed rolling window, e.g. the last 6 weeks.** Rejected: Listens fetched just before a long absence would never be checked again.
- **Everything since the Streaming History's last play.** Rejected: it grows without bound until a newer Streaming History arrives.

## Consequences

Changes older than the window never reach Loom: a MusicBrainz match ListenBrainz makes months later, a listen deleted long after it was fetched, or an offline play submitted months late.

A Listener without Streaming History has no ListenBrainz Listens from before they linked. Importing their whole history is a job for the export API, left until Loom is deployed.
