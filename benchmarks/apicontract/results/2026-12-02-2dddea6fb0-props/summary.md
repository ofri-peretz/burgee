# contractdiff props on the corpus — 2026-12-02-2dddea6fb0-props

Every property held on every contract that ran: 1000 values per payload and property, seed 1, median 1264 ms per contract. 13 contract(s) did not run (unread, crashed or timed out): unmeasured, not passed.

| contracts | total | ran | held | failed | unread | crashed |
| --- | --- | --- | --- | --- | --- | --- |
| documents | 4265 | 4253 | 4253 | 0 | 4 | 8 |
| pairs | 506 | 505 | 505 | 0 | 1 | 0 |

| property | values checked | counterexamples |
| --- | --- | --- |
| agreement | 1165885281 | 0 |
| round-trip | 1165885281 | 0 |
| normalise | 1165885281 | 0 |
| soundness | 170097538 | 0 |

Contracts that did not run (unmeasured):

- `apis-guru:APIs/amazonaws.com/redshift/2012-12-01/openapi.yaml` (document): Invalid string length
- `apis-guru:APIs/docusign.net/v2.1/openapi.yaml` (document): cannot parse /home/runner/work/_temp/apicontract-corpus/documents/apis-guru/APIs/docusign.net/v2.1/openapi.yaml: the stream contains non-printable characters (55359:48)
- `apis-guru:APIs/epa.gov/cwa/2019.10.15/swagger.yaml` (document): timed out after 300000 ms
- `apis-guru:APIs/epa.gov/echo/2019.10.15/swagger.yaml` (document): timed out after 300000 ms
- `apis-guru:APIs/evetech.net/0.8.6/swagger.yaml` (document): timed out after 300000 ms
- `apis-guru:APIs/kubernetes.io/unversioned/swagger.yaml` (document): timed out after 300000 ms
- `apis-guru:APIs/microsoft.com/graph-beta/1.0.1/openapi.yaml` (document): timed out after 300000 ms
- `apis-guru:APIs/microsoft.com/graph/1.0.1/openapi.yaml` (document): timed out after 300000 ms
- `apis-guru:APIs/sendgrid.com/1.0.0/openapi.yaml` (document): cannot parse /home/runner/work/_temp/apicontract-corpus/documents/apis-guru/APIs/sendgrid.com/1.0.0/openapi.yaml: the stream contains non-printable characters (13002:35)
- `apis-guru:APIs/yodlee.com/1.1.0/openapi.yaml` (document): Invalid string length
- `kubernetes:api/openapi-spec/swagger.json` (document): timed out after 300000 ms
- `twilio:spec/json/twilio_iam_organizations.json` (document): <--- Last few GCs --->
- `apis-guru:APIs/nexmo.com/application.v2/2.1.4/openapi.yaml#path-parameter-renamed` (pair): cannot resolve `#/paths/~1%7Bid%7D/get/responses/404`: nothing is at `/{id}`

Copied from the weekly `bench.yml` run 46778011380 (job log, `props` step): the run's `props-corpus` artifact is the full record.
