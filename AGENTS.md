# For AI agents

- **Helping someone install, set up or repair NullPointer?** Follow [the setup skill](.claude/skills/nullpointer-setup/SKILL.md). It starts with `node server/doctor.mjs`.
- **Changing the code?** Read [CONTRIBUTING.md](CONTRIBUTING.md). Run `make check` before you say it is done, and add your session to `product/credits.json`.
- New ways to fail belong in the doctor: a check in `server/doctor.ts`, its words in `contracts/doctor.ts`, and Spanish in `client/translations.ts`.
- `~/.nullpointer` is someone's real data. Tests and trials use another folder through `NULLPOINTER_HOME`.
