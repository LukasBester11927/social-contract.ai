# Bruno collections

API collections for [Bruno](https://www.usebruno.com/). Everything lives in
plain `.bru` files, so requests are reviewed in pull requests like any other
code.

## Opening the collection

1. Install Bruno (`brew install --cask bruno`) or the CLI (`npm i -g @usebruno/cli`).
2. **Open Collection** and pick `bruno-collections/social-contracts`.
3. Choose an environment:
   - `local`: the API on `http://localhost:3000/api` (`npm start`)
   - `docker`: through nginx on `http://localhost:8080/api` (`npm run docker:up`)
4. Set the `password` secret in the environment. Secrets are stored outside the
   repo, so each developer sets their own.

## Running from the terminal

```bash
npm run api:test          # from the repo root, against `local`
```

or directly:

```bash
cd bruno-collections/social-contracts
bru run --env local --exclude-tags=planned   # only implemented endpoints
bru run --env local                          # everything, including placeholders
```

Requests for endpoints that are designed but not yet built carry the `planned`
tag, so the default run stays green. Drop the tag from a request when its
endpoint ships.

## Conventions

- One folder per resource, `seq` ordering requests into a runnable flow.
- `Auth > Login` writes `accessToken` into a runtime variable; every other
  request picks it up through bearer auth. Bruno's cookie jar carries the
  httpOnly refresh cookie automatically.
- Every request carries `assert` blocks so `bru run` doubles as a smoke test.
- Never commit real credentials. Use `vars:secret` for anything sensitive.
