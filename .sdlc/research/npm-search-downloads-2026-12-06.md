# npm search: is it downloads? — the six misses against the #10 package, 2026-12-06

Intent [`npm-search`](../intents/npm-search/) criterion 4 sends its misses to "an adoption
intent": grow downloads until the phrase's top 10 is within reach. Before writing that plan, each
of the six misses was set against the package that holds #10 for its phrase. Read 2026-12-06 with
`https://registry.npmjs.org/-/v1/search?size=250&text=<phrase>` (`downloads.weekly`, `dependents`
and `searchScore` are fields of each result).

| Package | Phrase | Rank | Ours / wk | Ours, chars | Score | #10 package | #10 / wk | #10, chars | #10 score |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| controlroom | tui framework | #13 | 236 | 119 | 113.2 | @cel-tui/types | 30 | 56 | 142.5 |
| flagstaff | cli spinner | #23 | 286 | 148 | 115.0 | @dephub/spinner | 220 | 74 | 154.0 |
| burgee | cli framework | #96 | 8,368 | 255 | 84.1 | @artus-cli/artus-cli | 3,799 | 34 | 201.7 |
| seniority | config loader | #98 | 4,805 | 237 | 120.9 | @digifi/app-config-loader | 258 | 37 | 278.5 |
| bellpull | child process | #174 | 4,965 | 252 | 128.3 | async-child-process | 988 | 37 | 438.2 |
| oxmutate | mutation testing | #46 | 6,020 | 222 | 181.6 | @stryker-mutator/jest-runner | 976,415 | 104 | 432.5 |

**Five of the six already have more weekly downloads than the package at #10.** Only oxmutate
is downloads-bound: every one of its phrase's top 10 has at least 976k a week. For the other five,
the #10 package wins on a description a third to a seventh as long. Growing downloads would not
move them much: the 2026-11-15 fit puts the score at about downloads^0.14, so even five times the
downloads is a factor of 1.25.

## Length matters more than the first fit said

The two packages reworded on 2026-11-25 with no other change give a direct reading. Their scores
before (2026-11-25) and after (2026-12-06):

| Package | Chars | Downloads / wk | Score |
| --- | --- | --- | --- |
| controlroom | 251 → 119 | 559 → 236 | 79.4 → 113.2 |
| flagstaff | 250 → 148 | 847 → 286 | 84.4 → 115.0 |
| caique | 229 → 121 | 108 → 445 | 92.9 → 133.5 |
| roundel | 253 → 137 | 1,299 → 7,772 | 109.3 → 182.4 |

Taking the downloads term at ^0.14 out, controlroom's length term moved by 1.61 for a length ratio
of 2.11, and flagstaff's by 1.59 for 1.69: an exponent of about −0.6 to −0.9, not the −0.25 the
first fit gave. At −0.7:

| Package | Shortest three-sentence description | Predicted score | #10 score |
| --- | ---: | ---: | ---: |
| controlroom | 83 chars | ~146 | 142.5 |
| flagstaff | 81 chars | ~175 | 154.0 |
| burgee | ~95 chars | ~168 | 201.7 |
| seniority | ~90 chars | ~238 | 278.5 |
| bellpull | ~85 chars | ~275 | 438.2 |

The shortest description positioning R7 allows is the phrase, the dependency sentence (36–41
characters) and the migration clause, so about 80 characters. That reaches the top 10 for
controlroom and flagstaff and stops short for burgee, seniority and bellpull. Those three move up,
but a top-10 rank for them needs both: the shortest description and several times today's
downloads. The prediction is a two-point fit, so the next reading is what settles it.
