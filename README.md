# loom

## Development

### Production build

Run `npm run preview` to generate a production build and run a bundled production build.

The `@cloudflare/vite-plugin` can be used to monitor Network requests. Navigate to `http://127.0.0.1:8787/__debug` in Chrome and you will see a "Network" tab where you can monitor Network requests. It has cross-browser functionality; even if `http://127.0.0.1:8787/__debug` is run in Chrome, you can still monitor the app in Firefox, Vivaldi, Safari, you name it.

## Asking Loom

`npm run ask` puts questions to a local model in Ollama, as the Owner, from the command line instead of the Chat page. It's for trying questions and comparing models.

1. Install [Ollama](https://ollama.com/download) and pull the default model:

   ```sh
   ollama pull qwen3.6:35b-a3b
   ```

2. Set `OWNER_EMAIL` in `.dev.vars` to the email you sign in to Loom with. Sign in once with `npm run dev` and link ListenBrainz on the Connections page.
3. Run the questions in `scripts/ask/questions.txt`, or one of your own:

   ```sh
   npm run ask
   npm run ask -- --question "Who did I listen to most this month?"
   npm run ask -- --model <another pulled model>
   npm run ask -- --think
   ```

It reads the same local database as `npm run dev`, so the dev server doesn't need to be running. For each question it prints the tool calls and their rows, the answer, and the model's token counts and speed. `--think` turns on a thinking model's reasoning and shows it as the model writes it, which makes answers slower. With `--record`, the reasoning prints after the answer instead.

Loom sends `OLLAMA_NUM_CTX` (32768) on every request, so Ollama's server-wide `OLLAMA_CONTEXT_LENGTH` doesn't matter. To record test fixtures with `--record`, see `docs/ollama-api.md`.

## Invites

Only Invited email addresses can sign in. Add one by hand with wrangler:

```sh
npx wrangler d1 execute loom --local --command "INSERT INTO invites (email) VALUES ('friend@example.com')"
```

Use `--remote` instead of `--local` for the deployed database.
