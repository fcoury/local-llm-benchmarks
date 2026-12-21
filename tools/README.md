# Capture and review

Use Python 3.10+ and the zstd CLI. Run from the repository root. Export a closed session first. Keep the archive outside any Git checkout and outside the agent workspace.

```sh
python3 tools/archive.py Pi /path/to/session.jsonl "$HOME/.local/share/llm-private"
```

The command saves a private, content-addressed Zstandard archive and creates a fresh review directory. It never publishes or stages files. For Qwen Code, use `QwenCode` with a single native session JSONL containing message parts and provenance. For DSH, use `DSH` and its native session.v4.jsonl.zstd. For Vibe, use `Vibe` and a tar of one session’s journal JSONL segments. Keep child sessions separate. A compressed journal can also be rendered directly with `python3 tools/transcript.py Pi native.zst --dest /path/to/new-review`.

## Before publishing

1. Review the rendered messages, paths and event counts. The filter is a first pass. It retains explicit user and assistant text plus event names and status where recorded. It drops raw tool arguments and output, image payloads, reasoning fields and compaction summaries. Long text, link targets and byte sequences may be withheld. Some public messages still describe the model’s debugging process.
2. Record the actual prompt, configuration, interventions, native archive SHA-256 and independent result. A Vibe journal can begin after rotation. Counts reflect retained parent events. DSH and Pi checkpoints can include prior turns or abandoned branches. Never sum these as independent work.
3. Copy reviewed text and source only. Exclude fixtures, dependencies, caches, unrelated downloads, temporary probes containing binary data and generated memory dumps. Keep upstream license files. Historical source has local usernames replaced by LOCAL_USER. Some diagnostic scripts still assume the original layout.
4. Verify fixtures locally and inspect screenshots for private content. Keep runtime-dependent claims separate from observation. Commit a milestone when the state is known. Run `python3 tools/check.py` and `gitleaks git --log-opts=--all --redact` before pushing.

Native records stay in a separate local store. Public archive hashes cover the compressed file and therefore depend on its exact container and compression. No automatic background collection is enabled.
