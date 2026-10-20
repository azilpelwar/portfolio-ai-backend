# FX conversion

> Draft — Ankur to approve. Definitions and app mechanics only.

CapitalPulse converts money in SQL with `fx_rates`. The rate is the newest row for that pair on or before the value date, at most five days old. The same currency converts as 1 with no lookup. If no rate exists in that window, the point is dropped and the chart footnote says the rate was unavailable.
