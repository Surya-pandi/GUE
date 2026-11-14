begin;

-- Keep published times and existing booking rows so availability checks remain
-- accurate, but disable creating or changing appointments from client roles.
revoke all on function public.book_slot(text,uuid,text,integer)
  from public, anon, authenticated;
revoke all on function public.auto_book_counselling(uuid,date,text)
  from public, anon, authenticated;
revoke all on function public.request_campus_visit(uuid,timestamptz,integer,text)
  from public, anon, authenticated;
revoke all on function public.change_booking(text,uuid,text,text,uuid)
  from public, anon, authenticated;

commit;
