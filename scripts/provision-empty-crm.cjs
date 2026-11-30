const { PrismaClient } = require('@prisma/client');
const { spawnSync } = require('node:child_process');
const bcrypt = require('bcryptjs');

const target = process.env.CRM_YENI_DATABASE_URL_UNPOOLED;
const source = process.env.DIRECT_URL || process.env.DATABASE_URL;
const email = 'onurhan@kobikolay.com';
function run(bin, args, env, input) {
  const result = spawnSync(bin, args, {env, input, maxBuffer: 16*1024*1024});
  if (result.status !== 0 && bin==='psql') console.error('Schema SQL failure', result.stderr?.toString().match(/ERROR:\s+[^\n]{0,200}/)?.[0] || 'connection failed');
  if (result.status !== 0) throw new Error(bin + ' failed');
  return result.stdout;
}
function pgEnv(url) {
  const u = new URL(url);
  return {...process.env, PGHOST:u.hostname, PGPORT:u.port || '5432', PGDATABASE:decodeURIComponent(u.pathname.slice(1)), PGUSER:decodeURIComponent(u.username), PGPASSWORD:decodeURIComponent(u.password), PGSSLMODE:'require'};
}
async function main() {
  const password = process.env.CRM_INITIAL_ADMIN_PASSWORD;
  if (!target || !source || new URL(target).hostname === new URL(source).hostname || !password || password.length < 6 || Buffer.byteLength(password)>72) throw new Error('Invalid initial configuration');
  const db = new PrismaClient({datasourceUrl:target});
  try {
    const [{count}] = await db.$queryRaw`select count(*)::int as count from information_schema.tables where table_schema='public'`;
    if (!count) {
      const old = new PrismaClient({datasourceUrl:source});
      let major;
      try {
        const [row] = await old.$queryRaw`select current_setting('server_version_num')::int as version`;
        major = Math.floor(row.version/10000);
      } finally { await old.$disconnect(); }
      run('dnf',['install','-y','--quiet','postgresql'+major],process.env);
      const schema = run('pg_dump',['--schema-only','--schema=public','--no-owner','--no-privileges','--format=plain'],pgEnv(source));
      run('psql',['-X','-q','-v','ON_ERROR_STOP=1','--single-transaction','-f','-'],pgEnv(target), schema.toString().replace(/^CREATE SCHEMA public;$/gm, 'CREATE SCHEMA IF NOT EXISTS public;'));
    }
    await db.$transaction(async tx => {
      for (const {tablename} of await tx.$queryRaw`select tablename from pg_tables where schemaname='public'`) {
        if (['users','roles'].includes(tablename)) continue;
        const [row] = await tx.$queryRawUnsafe('select exists(select 1 from public."'+tablename.replaceAll('"','""')+'") as occupied');
        if(row.occupied) throw new Error('Target contains operational data');
      }
      if (!await tx.user.count() && !await tx.role.count()) {
        await tx.user.create({data:{email,name:'Onurhan',password:await bcrypt.hash(password,12),role:{create:{name:'Super Admin',permissions:['*']}}}});
      }
      const user=await tx.user.findUnique({where:{email},include:{role:true}});
      if(await tx.user.count()!==1 || await tx.role.count()!==1 || !user?.isActive || user.role.name!=='Super Admin' || !await bcrypt.compare(password,user.password)) throw new Error('Initial administrator verification failed');
    },{timeout:60000});
    console.log('Fresh CRM schema and initial administrator verified; operational tables empty.');
  } finally { await db.$disconnect(); }
}
main().catch(e=>{console.error('Fresh CRM setup failed:', /^(pg_dump|pg_restore|dnf) failed$/.test(e.message)?e.message:'configuration or verification failed');process.exitCode=1;});
