# How bank tracking with Gmail works



When you connect Gmail, CapitalPulse gets read-only access and looks only at transaction alert emails from your bank, such as card purchase or debit alerts. It never sends, changes or deletes email.

An AI model reads each alert and records the date, amount, currency, merchant, bank name and the last 4 digits of the account. Full account numbers are never stored.

Accounts, cash balances and recent transactions then appear on the Bank Accounts page. Press Sync to pick up new alerts.

This only works if your bank emails an alert for each transaction. Alerts that are deleted or never sent are missed. You can disconnect Gmail at any time.
