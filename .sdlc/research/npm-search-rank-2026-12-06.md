# npm search rank — the burgee family, 2026-12-06

Intent [`npm-search`](../intents/npm-search/) criterion 4, read after the shorter descriptions in
[D-20261125-npm-search-shorter-openings](../decisions/D-20261125-npm-search-shorter-openings.md)
went live: caique 2.1.5, controlroom 2.0.4, roundel 2.0.3 and flagstaff 2.0.5, all published
2026-11-25 at about 13:00 UTC. The reading was due one week later, on 2026-12-02, and was taken
on 2026-12-06 at 05:05 UTC, eleven days after publish. No description among those four has
changed since. Command:

```text
npx tsx scripts/npm-search-rank.ts --check   # exit 1: 6 primary phrases outside the top 10
```

| Package      | Kind      | Phrase                           | Rank |
| ------------ | --------- | -------------------------------- | ---- |
| bellpull     | primary   | child process                    | #157 |
| bellpull     | incumbent | cross-spawn alternative          | >250 |
| burgee       | primary   | cli framework                    | #96  |
| burgee       | incumbent | commander alternative            | >250 |
| caique       | primary   | cli prompts                      | #10  |
| caique       | incumbent | inquirer alternative             | >250 |
| closeout     | primary   | exit hook                        | #5   |
| closeout     | incumbent | signal-exit alternative          | >250 |
| controlroom  | primary   | tui framework                    | #13  |
| controlroom  | incumbent | ink alternative                  | >250 |
| flagstaff    | primary   | cli spinner                      | #23  |
| flagstaff    | incumbent | ora alternative                  | >250 |
| linegauge    | primary   | string width                     | #4   |
| linegauge    | incumbent | string-width alternative         | >250 |
| oxmutate     | primary   | mutation testing                 | #46  |
| oxmutate     | incumbent | stryker alternative              | >250 |
| paratext     | primary   | terminal hyperlinks              | #2   |
| paratext     | incumbent | ansi-escapes alternative         | >250 |
| roundel      | primary   | terminal colors                  | #9   |
| roundel      | incumbent | chalk alternative                | >250 |
| seniority    | primary   | config loader                    | #98  |
| seniority    | incumbent | cosmiconfig alternative          | >250 |
| truepass     | primary   | test integrity                   | #3   |
| truepass     | incumbent | eslint-plugin-vitest alternative | >250 |
| contractdiff | primary   | breaking change diff             | #3   |
| contractdiff | incumbent | oasdiff alternative              | >250 |
| truefit      | primary   | ts validator                     | #2   |
| truefit      | incumbent | zod alternative                  | >250 |
| provedone    | primary   | verified commits                 | #3   |
| provedone    | incumbent | commitlint alternative           | >250 |
| replz        | primary   | code review benchmark            | #1   |
| replz        | incumbent | promptfoo alternative            | >250 |
| hookset      | primary   | git hooks presets                | #1   |
| hookset      | incumbent | husky alternative                | >250 |
| triggerlist  | primary   | code review checklist            | #2   |
| triggerlist  | incumbent | danger alternative               | >250 |

## The four reworded packages

| Package     | Phrase          | 2026-11-18 | 2026-11-25 (long) | Now (short) | Top 10 |
| ----------- | --------------- | ---------- | ----------------- | ----------- | ------ |
| caique      | cli prompts     | #16        | #16               | #10         | yes    |
| roundel     | terminal colors | #20        | #21               | #9          | yes    |
| controlroom | tui framework   | #19        | #21               | #13         | no     |
| flagstaff   | cli spinner     | #34        | #35               | #23         | no     |

Every one of the four moved up after a week in which none had moved more than two places, so the
shorter description is what moved them. caique and roundel reached the top 10. controlroom and
flagstaff did not. By criterion 4 that leaves two of the seven within-reach packages missing, and
the decision says the next step for them is the adoption intent, not another rewording.

## The rest

closeout #5, linegauge #4 and paratext #2 hold. The downloads-bound four are bellpull #157,
burgee #96, oxmutate #46 and seniority #98, all missed as predicted. The seven packages published
2026-11-24 now rank #1 to #3 for their phrases, up from >250 on their first reading. No incumbent
phrase is in the first 250 for any package.
