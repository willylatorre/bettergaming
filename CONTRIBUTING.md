# Contributing to BetterGaming

BetterGaming maintains game-specific guides, builds, mechanics, and source
links intended for agent retrieval. Community edits are reviewed; private
game libraries belong to their owner. Do not submit account details, player
history, copyrighted guide text, unauthorized transcripts, or game assets
you do not have permission to redistribute.

## Knowledge contributions

1. Choose a game in Knowledge Studio (or submit a new community game).
2. Link the public source and provide factual, original notes for which you
   have processing permission. For supported public articles, request text
   extraction only when permitted. Do not bypass paywalls or download videos.
3. Select a target document (or use automatic selection). Keep subjects narrow:
   `walkthrough/chapter-03.md`, `bosses/boss-name.md`,
   `builds/character-name.md`, or `mechanics/combat.md`.
4. Check the proposed diff. Cite the specific source, game version/region if
   known, and distinguish verified observations from recommendations and
   uncertainties. Keep spoilers clearly labeled.
5. Community source submissions require the original-contribution license grant.
   Reviewers may label the resulting revision as CC BY-SA only after verifying
   eligibility; automated excerpts and unverified older revisions stay unmarked.
   Community changes wait for a human administrator; private changes apply
   after processing. The model evaluator is advisory. If the baseline changed,
   regenerate the proposal against the latest version.

Bookmarks and KnowledgeHub links are useful research starting points, not
independent evidence that any gameplay claim is correct. Community links can
be removed by review. See [revision history](docs/revision-history.md).

Repository seed files are under `knowledge/games/<game-id>/`; published
database changes are **not** overwritten by seed edits on restart. The public
[knowledge export](docs/community-export.md) is the easiest way to retrieve
the published snapshot. A repository PR changing a seed does not itself
modify an existing deployment's reviewed knowledge.

## Code contributions

Use Node 24 and a disposable PostgreSQL test database.

```sh
npm ci
npm test
npm run build
```

For integration tests, set TEST_DATABASE_URL to the disposable test database;
never use production. Keep the shared MCP catalog, server-side authorization,
and client UI schema synchronized. Do not commit credentials, user data, or
local environment files. Keep changes scoped and explain schema migrations,
privacy effects, tests, and rollback considerations.

Code contributions are offered under MIT; original community guide contributions
are offered under CC BY-SA 4.0 for rights you hold. Third-party materials and
private data are excluded. See the [license policy](NOTICE.md) and
[issue #1](https://github.com/willylatorre/bettergaming/issues/1).

## Community knowledge vs application code

Submit original game guide and manifest changes to [bettergaming-knowledge](https://github.com/willylatorre/bettergaming-knowledge), not the legacy bundled `knowledge/` directory. The application consumes an independent local Git snapshot. Community edits from in-app contribution reviews and authorized ingestion are queued for publication only after admin approval. Do not include raw transcripts, private memory, player data, credentials or unlicensed content. See [the Git architecture and cutover instructions](docs/community-git.md).
