# Device-Simulator test plan

- `test_core.py` covers backend path discovery, JSON-contract argument
  construction, error-code propagation, rejection of non-JSON output, bundle
  publishing from a fake backend, atomic failure (no bundle on a failed render),
  `latest` skipping damaged or foreign manifests, owner-only REPL history, and
  that the packaged and repository `SKILL.md` copies match.
- `test_full_e2e.py` covers the installed command's help, profile discovery
  with hardware details, native input failures and error codes, PNG export and
  overwrite behavior, retina export size, bundle capture and read-only latest
  lookup, and scripted REPL use.

A local loopback HTTP fixture serves a mobile page with a media-query-dependent
stylesheet. End-to-end tests exercise the actual Node Device Preview CLI and
WebKit. They verify PNG structure, device dimensions, server-observed user
agent, output metadata, and that lookup performs no HTTP requests.

## Run

```sh
CLI_ANYTHING_FORCE_INSTALLED=1 python -m pytest -v --tb=no agent-harness/cli_anything/device_simulator/tests
```

## Results (2026-12-04)

35 passed, both from the checkout (`PYTHONPATH=agent-harness`) and from an
installed wheel run outside the checkout with `CLI_ANYTHING_FORCE_INSTALLED=1`.
The Node suite passed 24/24 with `npm test`. Browser tests were headless;
desktop-window interaction, native iOS, and the optional cli-hub consumer were
outside verification.
