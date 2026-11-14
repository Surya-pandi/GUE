begin;

-- Saving a university should alert both parties in their dashboards and email
-- them even when optional notification email preferences are disabled.
create or replace function public.email_saved_university()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  student_email text;
  owner_email text;
  official_email text;
  owner_id uuid;
  university_name text;
  mail_body text;
begin
  select email into student_email from auth.users where id=new.student_id;
  select i.name,i.official_email,u.id,u.email
    into university_name,official_email,owner_id,owner_email
  from public.institutions i
  join auth.users u on u.id=i.owner_user_id
  where i.id=new.institution_id;

  mail_body:='A student saved '||university_name||' to their GUXPO account.';
  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
  values
    (new.student_id,'University saved: '||university_name,
      'You saved '||university_name||'. Find it in your saved universities.',
      'saved_university',new.institution_id),
    (owner_id,'University saved by a student',mail_body,
      'saved_university',new.institution_id);

  perform public.queue_transactional_email(
    array[student_email,owner_email,official_email],
    'University saved: '||university_name,
    mail_body||' View your GUXPO dashboard for details.'
  );
  return new;
end
$$;

-- Send an in-app alert and email receipt to the student, and alert/email the
-- destination university for direct enquiries. Generic contact goes to admins.
create or replace function public.submit_enquiry(payload jsonb)
returns void language plpgsql security definer set search_path=''
as $$
declare
  institution_id uuid;
  student_email text;
  student_name text;
  institution_name text;
  owner_id uuid;
  owner_email text;
  official_email text;
  enquiry_subject text;
  enquiry_message text;
  enquiry_id uuid;
  admin_row record;
begin
  if auth.uid() is null then raise exception 'Please sign in to send an enquiry.'; end if;
  perform public.throttle('contact:'||auth.uid(),5,3600);
  enquiry_subject:=coalesce(payload->>'subject','');
  enquiry_message:=coalesce(payload->>'message','');
  if length(enquiry_message) not between 10 and 4000
    or length(enquiry_subject) not between 3 and 180 then
    raise exception 'Check your subject and message.';
  end if;

  institution_id:=nullif(payload->>'institution_id','')::uuid;
  if institution_id is not null and not public.is_public(institution_id) then
    raise exception 'Institution unavailable.';
  end if;
  select p.full_name,a.email into student_name,student_email
  from public.profiles p join auth.users a on a.id=p.id
  where p.id=auth.uid();
  if student_email is null then raise exception 'Your account email could not be loaded.'; end if;

  insert into public.contact_enquiries(name,email,subject,message,institution_id,student_id)
  values(coalesce(student_name,'Student'),student_email,enquiry_subject,enquiry_message,institution_id,auth.uid())
  returning id into enquiry_id;

  insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
  values(auth.uid(),'Enquiry sent','Your enquiry has been sent. You will receive a reply through your account email.','enquiry',enquiry_id);

  if institution_id is not null then
    select i.name,i.official_email,u.id,u.email
      into institution_name,official_email,owner_id,owner_email
    from public.institutions i
    join auth.users u on u.id=i.owner_user_id
    where i.id=institution_id;
    insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
    values(owner_id,'New student enquiry',
      'A student sent an enquiry about '||institution_name||': '||enquiry_subject,
      'enquiry',enquiry_id);
    perform public.queue_transactional_email(
      array[student_email,owner_email,official_email],
      'Student enquiry: '||enquiry_subject,
      'A student sent an enquiry to '||institution_name||'.'||E'\n\nSubject: '||enquiry_subject||E'\n\nMessage: '||enquiry_message||E'\n\nStudent email: '||student_email
    );
  else
    for admin_row in select p.id,a.email from public.profiles p
      join auth.users a on a.id=p.id where p.role='super_admin'
    loop
      insert into public.notifications(user_id,title,message,notification_type,related_entity_id)
      values(admin_row.id,'New contact enquiry','A contact enquiry is waiting in the dashboard.','enquiry',enquiry_id);
      perform public.queue_transactional_email(
        array[student_email,admin_row.email],
        'Contact enquiry: '||enquiry_subject,
        'A contact enquiry was submitted.'||E'\n\nSubject: '||enquiry_subject||E'\n\nMessage: '||enquiry_message||E'\n\nSender email: '||student_email
      );
    end loop;
  end if;
end
$$;

revoke all on function public.submit_enquiry(jsonb) from public,anon;
grant execute on function public.submit_enquiry(jsonb) to authenticated;

commit;
