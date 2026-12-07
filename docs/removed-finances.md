# Раздел «Финансы» — убран (2026-12-07)

Раздел временно выключен из терминала: сейчас не нужен. Код живёт в истории git —
последний коммит, где он целиком: **`b9788b8`** (`git show b9788b8 --stat`).

## Что было
- Коллекции Payload: `debts`, `potential-debts`, `planned-payments`, `desired-expenses`, `incomes`
  (`src/collections/{Debts,PotentialDebts,PlannedPayments,DesiredExpenses,Incomes}.ts`)
- Страница `/debts` (`src/app/(frontend)/debts/`) и пункт «Финансы» в навигации
- REST-роуты `src/app/api/{debts,potential-debts,planned-payments,desired-expenses,incomes}/`
- Шапка: месячный расход (с тултипом), доход, общий/потенциальный долг, желаемые расходы;
  их считал `src/app/api/stats/route.ts` с фильтром по месяцу (`?month=&year=`)
- Ассистент: `get_finances`, `add_debt`, `add_potential_debt`, `close_debt`,
  `add_planned_payment`, `add_income`, `add_desired_expense` в `src/lib/assistant/tools.ts`,
  правила про долги в `prompt.ts`, быстрая кнопка «что по долгам?»

## Данные
Документы в MongoDB **не удалялись** — коллекции просто не подключены к Payload.
Вернуть: восстановить файлы из `b9788b8`
(`git checkout b9788b8 -- <пути выше>`), подключить коллекции в `src/payload.config.ts`,
`pnpm generate:types`.
