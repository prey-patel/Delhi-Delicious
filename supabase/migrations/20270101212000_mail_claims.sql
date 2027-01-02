-- Fail without altering existing rows if conflicting claims already exist.
create unique index email_logs_one_active_transactional_send
on public.email_logs(entity_type,entity_id,template_key,recipient_email)
where entity_type in ('order','reservation') and status in ('queued','sent');
