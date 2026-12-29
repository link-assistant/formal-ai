| dimension                         | formal-ai | cpp | csharp | go | java | js | kotlin | php | python | rust | swift |
|-----------------------------------|-----------|-----|--------|----|------|----|--------|-----|--------|------|-------|
| workflow files                    | 61        | 7   | 6      | 4  | 4    | 9  | 3      | 7   | 8      | 9    | 4     |
| jobs                              | 457       | 53  | 46     | 23 | 24   | 94 | 28     | 49  | 72     | 89   | 30    |
| jobs with timeout-minutes         | 185       | 34  | 24     | 12 | 12   | 47 | 18     | 26  | 34     | 49   | 16    |
| steps with timeout-minutes        | 153       | 1   | 3      | 0  | 0    | 2  | 0      | 7   | 5      | 1    | 0     |
| TEST_BUDGET_SECONDS uses          | 74        | 4   | 0      | 0  | 0    | 0  | 0      | 2   | 2      | 2    | 0     |
| budget-wrapper invocations        | 48        | 11  | 22     | 0  | 0    | 42 | 0      | 17  | 20     | 11   | 0     |
| checkout steps                    | 239       | 35  | 22     | 12 | 12   | 47 | 17     | 25  | 32     | 47   | 13    |
|   ... persist-credentials: false  | 234       | 35  | 22     | 4  | 2    | 48 | 17     | 25  | 32     | 45   | 13    |
| actions pinned by SHA             | 5         | 73  | 69     | 27 | 0    | 14 | 41     | 0   | 3      | 31   | 25    |
| actions pinned by tag             | 639       | 0   | 10     | 0  | 36   | 73 | 0      | 61  | 74     | 85   | 0     |
| docker:// image references        | 1         | 1   | 0      | 1  | 1    | 1  | 1      | 1   | 1      | 1    | 0     |
|   ... pinned by digest            | 1         | 1   | 0      | 1  | 1    | 1  | 1      | 1   | 1      | 1    | 0     |
| zizmor invocations                | 37        | 15  | 18     | 1  | 1    | 18 | 3      | 18  | 32     | 49   | 5     |
| ships .github/zizmor.yml          | yes       | yes | yes    | no | no   | yes | no     | yes | yes    | yes  | no    |
| ships .github/dependabot.yml      | no        | yes | yes    | yes | yes  | yes | yes    | yes | yes    | yes  | yes   |
| terminal status job               | yes       | yes | yes    | yes | no   | yes | yes    | yes | yes    | yes  | yes   |
| concurrency groups                | 119       | 27  | 24     | 10 | 12   | 44 | 18     | 6   | 27     | 46   | 4     |
|   ... cancel-in-progress: true    | 0         | 0   | 0      | 6  | 7    | 0  | 14     | 2   | 0      | 0    | 2     |
