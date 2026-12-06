---
"contractdiff": patch
---

`props` reads a contract whose `maxLength` or `maxItems` is too large to build a value past (redshift 2012-12-01 and yodlee say `2147483647`). Before, the agreement property's bound break threw `Invalid string length` and the whole contract went unread; now a bound at or past 2^20 is left unbroken and every other break still runs.
