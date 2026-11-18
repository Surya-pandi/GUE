begin;

-- Expose only basic details of students who have interacted with this university.
-- Do not grant broad access to student profiles, marks or parent contacts.
create function public.university_student_details(institution uuid, source text)
returns table(student_id uuid,full_name text,phone text,education_level text,district text,year_passed integer,interacted_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or source not in ('favourites','video') then raise exception 'Invalid student details request.'; end if;
  if not public.can_manage(institution,case when source='video' then 'bookings' else 'enquiries' end) then
    raise exception 'You do not have permission to view these student details.';
  end if;
  return query
    select p.id,p.full_name,p.phone,p.education_level,p.district,p.year_passed,engagement.latest
    from public.profiles p join (
      select s.student_id,max(s.created_at) as latest from public.saved_institutions s
      where source='favourites' and s.institution_id=institution group by s.student_id
      union all
      select a.student_id,max(a.created_at) as latest from public.counselling_appointments a
      where source='video' and a.institution_id=institution group by a.student_id
    ) engagement on engagement.student_id=p.id
    order by engagement.latest desc;
end $$;
revoke all on function public.university_student_details(uuid,text) from public,anon;
grant execute on function public.university_student_details(uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
