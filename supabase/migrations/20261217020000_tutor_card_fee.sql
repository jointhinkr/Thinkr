-- Card fees come out of tutor pay (Dec 16, 2026, Cami: "they get their percentage - card fees"; "everyone has to get
-- card fees deducted", founding tutors included). Starts with payments recorded from now on; rows already recorded keep
-- their pay. Stripe's fee is 2.9% plus 30 cents per charge. A package is one charge, so each of its session rows carries
-- 2.9% of its own amount plus its slice of the 30 cents. Payments added by hand (Zelle, cash) have no card fee.
-- With a promo code the fee is on what the family actually paid. tutor_share_cents is the tutor's pay after the fee;
-- card_fee_cents is the fee taken out of it.

alter table public.session_payments add column if not exists card_fee_cents integer not null default 0;

-- Estimated card fee for one session of this kind, used for pay the portal shows before a session is paid.
create or replace function public.portal_est_card_fee(p_key text, p_mins integer)
returns integer language sql immutable set search_path to '' as $$
  select case when coalesce(public.portal_price_cents(p_key), 0) <= 0 then 0
    else round((public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0 + public.portal_fee_cents(p_key, p_mins)) * 0.029 + 30)::int end;
$$;

-- On a new card payment row: record the fee and take it out of the tutor's share. Named to run after the homework
-- credit trigger and before zz_amb_cut, so the ambassador bonus is 10% of the tutor's pay after the fee.
create or replace function public.portal_card_fee_trigger()
returns trigger language plpgsql security definer set search_path to '' as $$
declare f int;
begin
  if new.source = 'stripe' and coalesce(new.amount_cents, 0) > 0 and coalesce(new.tutor_share_cents, 0) > 0 then
    f := round((new.amount_cents - coalesce(new.discount_cents, 0)) * 0.029 + 30.0 / greatest(coalesce(new.package_size, 1), 1))::int;
    f := least(greatest(f, 0), new.tutor_share_cents);
    new.card_fee_cents := f;
    new.tutor_share_cents := new.tutor_share_cents - f;
  end if;
  return new;
end $$;
revoke all on function public.portal_card_fee_trigger() from public, anon, authenticated;
drop trigger if exists zy_card_fee on public.session_payments;
create trigger zy_card_fee before insert on public.session_payments
  for each row execute function public.portal_card_fee_trigger();

-- A promo code lowers what the family paid, so the fee on those rows goes down and the tutor gets the difference back.
create or replace function public.portal_apply_stripe_discount(p_ref text, p_discount integer)
returns integer language plpgsql security definer set search_path to '' as $function$
declare d int := greatest(coalesce(p_discount, 0), 0); r0 text := left(p_ref, 200); r1 text := left(p_ref, 190) || '#';
  n int; per int; extra int;
begin
  if nullif(p_ref, '') is null then return 0; end if;
  update public.stripe_unmatched_payments set discount_cents = least(d, amount_cents) where stripe_ref = r0;
  select count(*) into n from public.session_payments
   where stripe_ref = r0 or left(stripe_ref, char_length(r1)) = r1;
  if n = 0 then return 0; end if;
  per := d / n; extra := d - per * n;
  update public.session_payments
     set discount_cents = least(amount_cents, per + case when stripe_ref = r0 then extra else 0 end)
   where stripe_ref = r0 or left(stripe_ref, char_length(r1)) = r1;
  -- Re-figure the card fee on what was actually charged, for rows that carry one and aren't paid out yet.
  update public.session_payments p
     set tutor_share_cents = p.tutor_share_cents + p.card_fee_cents - x.f, card_fee_cents = x.f
    from (select id, least(round((amount_cents - coalesce(discount_cents, 0)) * 0.029 + 30.0 / greatest(coalesce(package_size, 1), 1))::int,
                 tutor_share_cents + card_fee_cents) as f
            from public.session_payments
           where (stripe_ref = r0 or left(stripe_ref, char_length(r1)) = r1) and card_fee_cents > 0 and payout_sent_at is null) x
   where p.id = x.id and x.f <> p.card_fee_cents;
  return n;
end $function$;

-- A backup tutor who covers a session gets their own Ladder pay, minus that session's card fee.
do $$
declare d text := pg_get_functiondef('public.portal_backup_set_pay(uuid,integer,uuid)'::regprocedure);
  a text := 'public.portal_tutor_sessions_done(p_tutor) + 1), tutor_share_cents)';
begin
  if position('card_fee_cents' in d) = 0 then
    if position(a in d) = 0 then raise exception 'portal_backup_set_pay changed; update this migration'; end if;
    execute replace(d, a, 'public.portal_tutor_sessions_done(p_tutor) + 1) - card_fee_cents, tutor_share_cents)');
  end if;
end $$;

-- Tutor Earnings: pay shown before a session is paid is after the estimated card fee, and each row says its card fee.
do $$
declare d text := pg_get_functiondef('public.portal_my_earnings()'::regprocedure);
  a1 text := 'public.portal_tutor_cents_for(uid, c.price_key, c.mins, c.class_n, v_done + 1)) as tutor_cents,';
  a2 text := 'coalesce((select p.amb_cut_cents from pays p where p.request_id = c.id and p.n = s.n and s.n <= c.n_paid), 0) as amb_cut,';
  a3 text := '''amb_cut_cents'', x.amb_cut,';
begin
  if position('card_fee_cents' in d) = 0 then
    if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then
      raise exception 'portal_my_earnings changed; update this migration';
    end if;
    d := replace(d, a1, 'public.portal_tutor_cents_for(uid, c.price_key, c.mins, c.class_n, v_done + 1) - public.portal_est_card_fee(c.price_key, c.mins)) as tutor_cents,');
    d := replace(d, a2, a2 || E'\n      case when s.n <= c.n_paid then coalesce((select p.card_fee_cents from pays p where p.request_id = c.id and p.n = s.n), 0)'
                             || E'\n           else public.portal_est_card_fee(c.price_key, c.mins) end as card_fee,');
    d := replace(d, a3, a3 || ' ''card_fee_cents'', x.card_fee,');
    execute d;
  end if;
end $$;
