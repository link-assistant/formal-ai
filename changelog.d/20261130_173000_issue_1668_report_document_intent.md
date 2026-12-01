---
bump: patch
---

### Fixed

- "Составь отчёт об ошибке", the bare "Отчёт об ошибке" and "Отправь отчёт об ошибке" (and their English, Hindi, Chinese and Spanish equivalents) now all open the Formal AI bug-report flow, while questions such as "What is a bug report?" or "Read the error report in log.txt" no longer trigger it: the report-document noun phrase is a data-owned role, cut out before the verb/subject rule (issue #1668).
