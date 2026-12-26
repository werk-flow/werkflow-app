-- Two findings of a prepared month: recorded time on a day outside the person's
-- employment, which blocks the close, and a person of the month's last close who
-- no longer belongs to it, which needs an approval. Only new values: every
-- stored finding and its decision stay as they are.
alter type public.time_period_finding_kind add value if not exists 'time_outside_employment';
alter type public.time_period_finding_kind add value if not exists 'left_since_close';
