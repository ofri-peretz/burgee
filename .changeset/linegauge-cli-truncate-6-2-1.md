---
"linegauge": minor
---

`linegauge/cli-truncate` follows cli-truncate 6.2.1 (26 / 26). A fractional column budget is floored. A truncation mark as wide as the budget or wider is cut to fit it, where 6.2.0 returned a mark wider than the line. `space` now also applies under `preferTruncationOnSpace`, is ignored for an empty mark, and is dropped when it would leave no visible text. `preferTruncationOnSpace` no longer breaks at a space that leaves only blank text. A colon-form SGR opener (`\u001B[38:2::255:0:0m`) keeps the mark inside its style.
