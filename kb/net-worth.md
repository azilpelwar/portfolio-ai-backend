# How CapitalPulse computes net worth

> Draft — Ankur to approve. Definitions and app mechanics only.

Net worth is the sum of holding market values plus bank balances, converted into the currency you asked for. Conversion uses the latest usable `fx_rates` row on or before the as-of date, looking back at most five days. A holding with no price is left out of the total and listed as missing. Closed lots with zero shares are left out.
