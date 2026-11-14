begin;

-- Remove the unused private realtime room authorization. Counselling remains
-- a scheduled 60-minute appointment; migration 026's duration enforcement stays.
drop policy if exists counselling_room_broadcast_read on realtime.messages;
drop policy if exists counselling_room_broadcast_write on realtime.messages;
drop function if exists public.can_join_counselling_topic(text);

commit;
