# Clean Feed (净流)

[中文 README](README.md)

Clean Feed (净流) is a browser extension that cleans up social feeds **you** choose: ads, bots, course-selling funnels, rage-bait, NSFW text, and AI-mass-produced posts. A layered local rule engine decides first; an optional model pass (bring your own key) only handles the ambiguous items.

[GitHub](https://github.com/feigweb/clean-your-platform) · Chrome / Edge (Manifest V3) · no build step · no telemetry · MIT

## What it does

- **Per-platform switches** — ads, spam/scams, course selling, extreme speech, bots, abuse, sexual text, political flame-bait, plus account labels and NSFW on X/Reddit.
- **Three strictness tiers** — small (only unambiguous terms), medium (adds context words), large (weak signals, lower threshold).
- **Four decision layers** — author lists → platform markers (promoted/bot/labeled/NSFW) → layered lexicon scoring → optional model pass.
- **Placeholder bars** — hidden items collapse into a one-line note with “show” and “block author”; negative feedback fades overused terms.
- **BYOK model layer** — any OpenAI-compatible endpoint, 13 provider presets, median-latency speed test, cache, per-author learning, daily token budget. The key never leaves the background worker.
- **Generic mode** — opt in per site, permission is requested on click.

## Install

```bash
npm ci          # dev dependency for tests only
npm run zip     # → dist/clean-your-platform-<version>.zip
```

Chrome / Edge: `chrome://extensions` → enable Developer mode → **Load unpacked** → pick `extension/`.

## Privacy

- Default: zero network requests. Rules run locally.
- With the model layer on, only items the rules find ambiguous are sent — to the endpoint you configured. Handle/link redaction is available.
- No telemetry. Caches, counters and logs live in `storage.local` and can be cleared in the options page.
- Full policy: [PRIVACY.md](PRIVACY.md).

## Development

Node ≥ 20.11. No bundler: scripts are IIFEs attached to `globalThis.CYP`, declared in manifest order so the same files run as content scripts and a classic service worker.

```bash
npm test        # 89 checks: logic, DOM adapters, engine end-to-end, manifest
npm run check   # manifest / file references / load order only
npm run icons   # regenerate PNG icons (needs Python 3 + Pillow)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for adding a site adapter or provider preset. The design system and UI rules live in [docs/UI.md](docs/UI.md); the Chinese docs cover the rule sets (`docs/RULES.md`) and model contract (`docs/LLM.md`).

## License

[MIT](LICENSE). Not affiliated with X, Bilibili, Discord, Reddit, YouTube, TikTok or Xiaohongshu. The extension only changes local rendering; it never calls platform APIs or modifies account data.
