# Contributing

Thanks for helping out. The most useful contributions right now:

- **Price updates.** Video API prices change constantly. If a rate in `src/pricing/models.ts` is out of date or missing, open a PR with the new number, a link to the page you found it on, and the date you checked it.
- **Provider adapters** for real platforms (see `docs/writing-a-provider.md`).
- **Storage examples** for Postgres, Supabase or other databases.

## Adding or updating a price

Every entry needs:

- `usdPerSecond`: USD per second of output video
- `source`: an `https://` link to where the price is published
- `verifiedAt`: the date you checked it (`YYYY-MM-DD`)
- `minSeconds` / `maxSeconds` if the platform limits clip length

If the platform bills in tokens or units rather than seconds, convert to a per-second figure and explain the conversion in `notes`.

## Development

```bash
npm install
npm run typecheck
npm test
```

Please add or update tests for any behavior change. Keep the library free of runtime dependencies.

## Reporting bugs

Open an issue with what you ran, what you expected, and what happened. For billing bugs (credits charged or refunded incorrectly), a failing test case is the fastest path to a fix.
