-- Expired cards can still be pending. With a sparse expiry index, Aufgaben
-- can choose the creation index and read every expired card of the author.
-- @destructive: after release d27943a045: ai_approvals_pending_expiry_idx already covers the same organization and user and can seek past expired cards.
drop index public.ai_approvals_pending_idx;
