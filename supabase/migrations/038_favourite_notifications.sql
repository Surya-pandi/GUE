begin;

-- One email is queued for each successful favourite insertion. Repeated saves
-- of an existing row do not run this trigger; removing and saving again creates
-- a new event and intentionally sends a fresh notification.
create or replace function public.email_saved_university()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  student_email text;
  student_name text;
  owner_id uuid;
  owner_email text;
  official_email text;
  university_name text;
  mail_body text;
begin
  select p.full_name,u.email
    into student_name,student_email
  from public.profiles p
  join auth.users u on u.id=p.id
  where p.id=new.student_id;

  select i.name,i.owner_user_id,i.official_email,u.email
    into university_name,owner_id,official_email,owner_email
  from public.institutions i
  left join auth.users u on u.id=i.owner_user_id
  where i.id=new.institution_id;

  if university_name is null or official_email is null then
    raise exception 'The university email recipient could not be loaded.';
  end if;

  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
  values(new.student_id,'University saved: '||university_name,
    'You saved '||university_name||'. Find it in your saved universities.',
    'saved_university',new.institution_id);

  if owner_id is not null then
    insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
    values(owner_id,'University saved by a student',
      'A student added '||university_name||' to their favourites. Sign in to view engagement.',
      'saved_university',new.institution_id);
  end if;

  mail_body := 'Hello '||university_name||','||E'\n\n'
    ||'Good news! A student has added your university to their favourite list on GUXPO.'||E'\n\n'
    ||'Student Name: '||coalesce(nullif(trim(student_name),''),'Student')||E'\n'
    ||'Student Email: '||coalesce(student_email,'Not available')||E'\n'
    ||'University: '||university_name||E'\n\n'
    ||'Log in to your GUXPO dashboard to view your engagement.'||E'\n\n'
    ||'Regards,'||E'\nGlobal Universities Expo (GUXPO)'||E'\nhttps://guxpo.com';

  perform public.queue_transactional_email(
    array[student_email,owner_email,official_email],
    'A Student Added Your University to Favourites!',
    mail_body
  );

  return new;
end
$$;

drop trigger if exists saved_university_transactional_email on public.saved_institutions;
create trigger saved_university_transactional_email
after insert on public.saved_institutions
for each row execute function public.email_saved_university();

commit;
