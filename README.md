# avdeyev.dev

One Rust/Ratatui portfolio: native terminal with Crossterm, browser WASM with
Ratzilla. The website has no frontend framework. CV generation is isolated in
`cv/` and uses Bun/Forme.

## Local development

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
bun install --cwd cv --frozen-lockfile
bun run --cwd cv build
cargo xtask build
cargo xtask serve
```

Browser: http://127.0.0.1:5174. Rebuild and restart after source changes.

```sh
cargo run --release -p avdeyev-tui
# or, while the local server is running:
curl -qfsS http://127.0.0.1:5174 | sh
```

Arrows or H/J/K/L navigate; Tab/Shift-Tab move focus; Enter opens; C copies
email; ? opens help; Esc closes it. Q or Ctrl-C exits the native app.

## Deployment

Push to `master` builds the four native binaries, optimized WASM/JS and CV,
publishes all six executable assets in a `build-<commit SHA>` GitHub Release,
then deploys the static site, launchers, current checksum manifest and Worker.
Set GitHub secrets `CLOUDFLARE_API_TOKEN` (Workers edit) and `CLOUDFLARE_ACCOUNT_ID`.
The release repository must be public. `wrangler.jsonc` binds the Worker to
`avdeyev.dev` as a Custom Domain during deployment.

`cargo xtask package-release release dist build-<commit-sha>` hashes all six final
artifacts and writes `dist/checksums.txt`. Only the current manifest is deployed,
at `https://avdeyev.dev/checksums.txt`, with `Cache-Control: no-cache`. Its first
line identifies the release; the remaining lines contain SHA-256 and asset names.
The production `install.sh` is copied literally and always trusts this fixed
HTTPS origin without following redirects for the manifest. It downloads the
selected binary directly from the identified GitHub Release and checks its hash
before execution. No production checksum or executable asset is read from a
local fallback, and checksums are never obtained from GitHub.

The browser fetches the same manifest with same-origin mode and redirects disabled.
Because GitHub Release downloads do not provide reliable browser CORS access, the
Worker proxies only the two named JS/WASM files from that release. The proxy allows
only HTTPS and explicit GitHub download hosts, forwards no client credentials,
and does not deploy copies of JS/WASM as static assets. The browser hashes the
received bytes before importing JS or starting WASM. It reads the manifest once
per boot so both files belong to the same release even during a deployment.
These checks trust the delivered HTML/installer and the domain's TLS connection.

`cargo xtask wasm` builds optimized local assets and a `release local` manifest in
`public/checksums.txt`. Local `cargo xtask serve` serves those directly and uses
`install-dev.sh` for native terminal previews. Dev builds (`cargo xtask wasm` or `cargo xtask build`) permit HTTP for loopback.
Production builds use `cargo xtask wasm --production`: HTTP is disabled even on
localhost, and the WASM launch command permits HTTPS only. CI explicitly selects
production mode, and release packaging rejects development HTML.

## Sources and checks

Portfolio: `tui/content.json`, shared widgets: `tui/src/widgets.rs`.
`web/index.html` builds to static HTML with JSON-LD via `cargo xtask metadata`.
CV: `cv/resume.json`, `cv/presentation.json`, `cv/document.tsx`.
The CV build validates the two-page PDF and its attached/public JSON Resume.

```sh
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
bun test --cwd cv
bun run --cwd cv typecheck
```

Code: MIT. Personal content and third-party assets: see [LICENSING.md](LICENSING.md).

Production downloads require HTTPS, including curl redirects. The Worker rejects HTTP with 403 and sends HSTS on HTTPS responses. The browser loader refuses redirects; HTTP is allowed only for a same-origin loopback development preview.

The displayed launch command uses `curl -qfsS`: `-q` ignores curlrc and redirects
are not followed. Its explicit URL uses HTTPS in production and permits HTTP only
for loopback in a development build.
