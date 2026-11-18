import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { checkHostStartedCounselling } from "./host-started-counselling";

for (const repair of [false, true]) {
test(repair ? "the counselling repair installs missing tables after migration 038" : "the complete migration chain applies in numeric order", async () => {
 const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
 try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema storage;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema public,auth,storage to anon,authenticated,service_role;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
 alter table storage.objects enable row level security;
 create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
 grant select,insert,delete on storage.objects to authenticated;`);

 await db.exec(`create schema realtime;
 create table realtime.messages (id bigint, extension text);
 alter table realtime.messages enable row level security;
 create function realtime.topic() returns text language sql as $$select ''::text$$;
 create publication supabase_realtime;`);
 const files = (await readdir("supabase/migrations")).filter(file=>file.endsWith(".sql")).sort();
 for (const file of files) {
   if (repair && Number(file.slice(0, 3)) >= 39) continue;
   try { await db.exec(await readFile(`supabase/migrations/${file}`, "utf8")); }
   catch (error) { throw new Error(`Migration ${file} failed`, { cause: error }); }
 }
 if (repair) await db.exec(await readFile("supabase/repair-counselling-setup.sql", "utf8"));
 assert.ok(files.includes("041_counselling_host_permissions.sql"));
 assert.equal((await db.query("select * from public.counselling_appointments")).rows.length,0);
 assert.equal((await db.query("select * from public.institution_counselling_weekly_hours")).rows.length,0);
 assert.equal((await db.query("select * from public.institution_counselling_blocks")).rows.length,0);
 if (!repair) await checkHostStartedCounselling(db);
 } finally { await db.close(); }
});
}
