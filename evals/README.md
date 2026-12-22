# Kit evals

`claude plugin eval` suites live in `mods/<mod>/evals/<case>/{prompt.md,graders/*.md}`. cache-tax, reflect and savvy are interface mods (band/pane, they do not change behaviour), so their cases are "no interference" regression tests. blast-radius does change behaviour (it stops destructive commands): only there does the `with-without` difference mean something.

```bash
cd mods/blast-radius && claude plugin eval . --trust-plugin --ablation with-without --max-cost-usd 1 --no-publish
```

Prerequisite: the `claude` CLI is signed in (`claude /login`); the eval child does not inherit the desktop session ("Not logged in"). The mods depend on the desktop mod engine (the `claude-code` module); whether they load in a headless child has NOT been run or verified.
