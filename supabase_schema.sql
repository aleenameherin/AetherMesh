-- NexusAgents (SNS Workbench Edition) — Supabase PostgreSQL Schema
-- Run this script in your Supabase Project -> SQL Editor.

create table if not exists public.nexus_users (
  id text primary key,
  name text not null,
  email text not null unique,
  password_hash text not null,
  role text not null default 'admin',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.nexus_agents (
  id text primary key,
  user_id text not null references public.nexus_users(id) on delete cascade,
  name text not null,
  role text not null,
  specialty text default '',
  instructions text default '',
  capabilities jsonb not null default '[]'::jsonb,
  can_delegate boolean not null default true,
  is_active boolean not null default true,
  avatar_color text default '#6366f1',
  webhook_url text default '',
  status text not null default 'idle',
  tasks_completed integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nexus_tasks (
  id text primary key,
  user_id text not null references public.nexus_users(id) on delete cascade,
  title text not null,
  objective text not null,
  agent_ids jsonb not null default '[]'::jsonb,
  priority text not null default 'medium',
  require_approval boolean not null default true,
  status text not null default 'created',
  progress_pct integer not null default 0,
  current_phase text default '',
  error_message text default '',
  execution_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nexus_subtasks (
  id text primary key,
  task_id text not null references public.nexus_tasks(id) on delete cascade,
  user_id text not null references public.nexus_users(id) on delete cascade,
  title text not null,
  description text default '',
  agent_id text,
  agent_name text default '',
  agent_role text default '',
  delegated_by_agent_id text,
  delegated_by_name text,
  depends_on jsonb not null default '[]'::jsonb,
  status text not null default 'pending',
  progress_pct integer not null default 0,
  output text default '',
  key_findings jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nexus_messages (
  id text primary key,
  task_id text not null references public.nexus_tasks(id) on delete cascade,
  user_id text not null references public.nexus_users(id) on delete cascade,
  sender_type text not null,
  sender_id text,
  sender_name text not null,
  sender_role text default '',
  recipient_id text,
  recipient_name text default 'All Agents',
  message_type text not null,
  content text not null,
  subtask_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.nexus_results (
  id text primary key,
  task_id text not null references public.nexus_tasks(id) on delete cascade,
  user_id text not null references public.nexus_users(id) on delete cascade,
  summary text default '',
  final_document text default '',
  action_items jsonb not null default '[]'::jsonb,
  contributing_agents jsonb not null default '[]'::jsonb,
  execution_id text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nexus_approvals (
  id text primary key,
  task_id text not null references public.nexus_tasks(id) on delete cascade,
  user_id text not null references public.nexus_users(id) on delete cascade,
  decision text not null,
  notes text default '',
  reviewed_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_nexus_agents_user on public.nexus_agents(user_id);
create index if not exists idx_nexus_tasks_user on public.nexus_tasks(user_id);
create index if not exists idx_nexus_subtasks_task on public.nexus_subtasks(task_id);
create index if not exists idx_nexus_messages_task on public.nexus_messages(task_id);
create index if not exists idx_nexus_results_task on public.nexus_results(task_id);
create index if not exists idx_nexus_approvals_task on public.nexus_approvals(task_id);

-- Row Level Security (permissive starter policies for client-side anon key usage;
-- tighten with Supabase Auth JWT claims if migrating auth to supabase.auth).
alter table public.nexus_users enable row level security;
alter table public.nexus_agents enable row level security;
alter table public.nexus_tasks enable row level security;
alter table public.nexus_subtasks enable row level security;
alter table public.nexus_messages enable row level security;
alter table public.nexus_results enable row level security;
alter table public.nexus_approvals enable row level security;

drop policy if exists "nexus_users_all" on public.nexus_users;
create policy "nexus_users_all" on public.nexus_users for all to anon, authenticated using (true) with check (true);

drop policy if exists "nexus_agents_all" on public.nexus_agents;
create policy "nexus_agents_all" on public.nexus_agents for all to anon, authenticated using (true) with check (true);

drop policy if exists "nexus_tasks_all" on public.nexus_tasks;
create policy "nexus_tasks_all" on public.nexus_tasks for all to anon, authenticated using (true) with check (true);

drop policy if exists "nexus_subtasks_all" on public.nexus_subtasks;
create policy "nexus_subtasks_all" on public.nexus_subtasks for all to anon, authenticated using (true) with check (true);

drop policy if exists "nexus_messages_all" on public.nexus_messages;
create policy "nexus_messages_all" on public.nexus_messages for all to anon, authenticated using (true) with check (true);

drop policy if exists "nexus_results_all" on public.nexus_results;
create policy "nexus_results_all" on public.nexus_results for all to anon, authenticated using (true) with check (true);

drop policy if exists "nexus_approvals_all" on public.nexus_approvals;
create policy "nexus_approvals_all" on public.nexus_approvals for all to anon, authenticated using (true) with check (true);
