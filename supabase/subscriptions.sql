-- For Me：订阅表 + profiles.stripe_customer_id
-- 请在 Supabase SQL Editor 中执行本脚本

-- 订阅表
create table if not exists subscriptions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users(id) not null unique,
  stripe_subscription_id text unique,
  stripe_customer_id text,
  -- status: trialing(试用中), active(已付费), past_due(扣费失败), canceled(已取消但当前周期仍可用完)
  status text not null default 'trialing',
  -- plan: trialing(试用中), monthly(月付), yearly(年付)
  plan text,
  trial_start timestamptz not null default now(),
  trial_end timestamptz not null default (now() + interval '7 days'),
  current_period_start timestamptz,
  current_period_end timestamptz,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- profiles 表加 Stripe Customer 字段
alter table profiles add column if not exists stripe_customer_id text;

-- RLS：用户只能读/改自己的订阅；写入主要由 Service Role（Webhook / 注册回调）完成
alter table subscriptions enable row level security;

drop policy if exists "Users can view own subscription" on subscriptions;
create policy "Users can view own subscription"
  on subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "Users can update own subscription" on subscriptions;
create policy "Users can update own subscription"
  on subscriptions for update
  using (auth.uid() = user_id);

-- Service Role 在服务端绕过 RLS，无需额外 for all using(true) 策略（避免误开放给 anon）
