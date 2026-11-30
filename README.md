# loom

## Development

### Production build

Run `npm run preview` to generate a production build and run a bundled production build.

The `@cloudflare/vite-plugin` can be used to monitor Network requests. Navigate to `http://127.0.0.1:8787/__debug` in Chrome and you will see a "Network" tab where you can monitor Network requests. It has cross-browser functionality; even if `http://127.0.0.1:8787/__debug` is run in Chrome, you can still monitor the app in Firefox, Vivaldi, Safari, you name it.

## Invites

Only Invited email addresses can sign in. Add one by hand with wrangler:

```sh
npx wrangler d1 execute loom --local --command "INSERT INTO invites (email) VALUES ('friend@example.com')"
```

Use `--remote` instead of `--local` for the deployed database.
