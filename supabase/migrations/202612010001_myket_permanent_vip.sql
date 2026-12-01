-- Myket one-time VIP purchase tracking and atomic entitlement activation.
create table if not exists public.lir9_myket_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sku text not null,
  developer_payload text not null unique,
  status text not null default 'pending' check (status in ('pending','verified')),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  order_id text unique,
  purchase_token text unique,
  package_name text,
  purchase_time bigint,
  original_json jsonb,
  signature text,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists lir9_myket_purchases_user_status_idx
  on public.lir9_myket_purchases(user_id, status, created_at desc);

alter table public.lir9_myket_purchases enable row level security;
revoke all on table public.lir9_myket_purchases from anon, authenticated;
grant all on table public.lir9_myket_purchases to service_role;

create or replace function public.finalize_lir9_myket_vip_purchase(
  p_user_id uuid, p_sku text, p_developer_payload text, p_order_id text,
  p_purchase_token text, p_package_name text, p_purchase_time bigint,
  p_original_json jsonb, p_signature text
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_purchase public.lir9_myket_purchases%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_user_id is null or p_sku is null or p_developer_payload is null
     or p_order_id is null or p_order_id = ''
     or p_purchase_token is null or p_purchase_token = ''
     or p_package_name is null or p_purchase_time is null
     or p_original_json is null or p_signature is null then
    raise exception 'Missing verified purchase fields';
  end if;

  select * into v_purchase from public.lir9_myket_purchases
   where developer_payload = p_developer_payload for update;

  if not found then
    select * into v_purchase from public.lir9_myket_purchases
     where order_id = p_order_id or purchase_token = p_purchase_token
     limit 1 for update;
    if found and v_purchase.status = 'verified'
       and v_purchase.user_id = p_user_id
       and v_purchase.order_id = p_order_id
       and v_purchase.purchase_token = p_purchase_token then
      insert into public.lir9_user_plans (user_id, plan, expires_at, updated_at)
      values (p_user_id, 'vip', null, v_now)
      on conflict (user_id) do update
        set plan = 'vip', expires_at = null, updated_at = excluded.updated_at;
      return jsonb_build_object('success', true, 'already_verified', true);
    end if;
    raise exception 'Purchase session not found';
  end if;

  if v_purchase.status = 'verified' then
    if v_purchase.user_id = p_user_id and v_purchase.order_id = p_order_id
       and v_purchase.purchase_token = p_purchase_token then
      insert into public.lir9_user_plans (user_id, plan, expires_at, updated_at)
      values (p_user_id, 'vip', null, v_now)
      on conflict (user_id) do update
        set plan = 'vip', expires_at = null, updated_at = excluded.updated_at;
      return jsonb_build_object('success', true, 'already_verified', true);
    end if;
    raise exception 'Purchase session already used';
  end if;

  if v_purchase.user_id <> p_user_id or v_purchase.sku <> p_sku
     or v_purchase.expires_at <= v_now then
    raise exception 'Purchase session invalid or expired';
  end if;

  update public.lir9_myket_purchases set status = 'verified',
    order_id = p_order_id, purchase_token = p_purchase_token,
    package_name = p_package_name, purchase_time = p_purchase_time,
    original_json = p_original_json, signature = p_signature, verified_at = v_now
   where id = v_purchase.id;

  insert into public.lir9_user_plans (user_id, plan, expires_at, updated_at)
  values (p_user_id, 'vip', null, v_now)
  on conflict (user_id) do update
    set plan = 'vip', expires_at = null, updated_at = excluded.updated_at;

  return jsonb_build_object('success', true, 'already_verified', false);
end;
$function$;

revoke all on function public.finalize_lir9_myket_vip_purchase(uuid,text,text,text,text,text,bigint,jsonb,text) from public, anon, authenticated;
grant execute on function public.finalize_lir9_myket_vip_purchase(uuid,text,text,text,text,text,bigint,jsonb,text) to service_role;
