import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const db = new PGlite({ extensions: { btree_gist } });
const directory = new URL("../supabase/", import.meta.url);
const admin = "11111111-1111-4111-8111-111111111111";
const customer = "22222222-2222-4222-8222-222222222222";
const tables = ["products", "services", "days", "bookings"];

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables
      to anon, authenticated, service_role;
    create schema auth;
    grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    insert into auth.users values ('${admin}');
  `);

  for (const file of ["roles.sql", "products.sql", "agenda.sql"]) {
    await db.exec(await readFile(new URL(file, directory), "utf8"));
  }
  await db.exec(`
    update public.user_roles set role = 'ADMIN' where user_id = '${admin}';
    insert into auth.users values ('${customer}');
  `);
});

beforeEach(async () => {
  await db.exec(`begin; set local "request.jwt.claim.sub" = '${customer}'`);
});
afterEach(async () => { await db.exec("rollback"); });
after(async () => { await db.close(); });

// Un error esperado aborta la transacción hasta volver al savepoint.
async function rejected(sql: string, code: string) {
  await db.exec("savepoint attempt");
  try {
    await assert.rejects(db.query(sql), { code }, sql);
  } finally {
    await db.exec("rollback to attempt; release attempt");
  }
}

test("asigna CUSTOMER al alta y permite asignar ADMIN a una cuenta previa", async () => {
  const result = await db.query("select user_id, role from user_roles order by user_id");
  assert.deepEqual(result.rows, [
    { user_id: admin, role: "ADMIN" },
    { user_id: customer, role: "CUSTOMER" },
  ]);
  await db.exec(`delete from auth.users where id = '${customer}'`);
  assert.deepEqual((await db.query("select user_id from user_roles")).rows, [{ user_id: admin }]);
});

test("cada cuenta ve solo su rol y no puede ascenderse", async () => {
  await db.exec("set local role anon");
  await rejected("select * from user_roles", "42501");
  await db.exec("set local role authenticated");
  assert.deepEqual((await db.query("select * from user_roles")).rows,
    [{ user_id: customer, role: "CUSTOMER" }]);
  await rejected("update user_roles set role = 'ADMIN'", "42501");
  await rejected("delete from user_roles", "42501");
  await rejected(`insert into user_roles values ('${customer}', 'ADMIN')`, "42501");
  await db.exec(`set local "request.jwt.claim.sub" = '${admin}'`);
  assert.deepEqual((await db.query("select * from user_roles")).rows,
    [{ user_id: admin, role: "ADMIN" }]);
});

const tuesday = "2099-01-06";
const sunday = "2099-01-11";
const service = "33333333-3333-4333-8333-333333333333";
const short = "44444444-4444-4444-8444-444444444444";

async function setupAgenda() {
  await db.exec(`
    set local role service_role;
    insert into services(id,name,duration,price) values
      ('${service}','Corte QA',60,10000), ('${short}','Barba QA',30,5000);
  `);
}

function booking(time: string, date = tuesday, id = service) {
  return `insert into bookings(service_id,date,time,name,email,whatsapp)
    values ('${id}','${date}','${time}','Cliente QA','qa@example.com','1100000000')
    returning duration, status`;
}

for (const role of ["anon", "authenticated"]) {
  test(`${role} no tiene permisos directos sobre catálogo ni agenda`, async () => {
    await db.exec(`set local role ${role}`);
    for (const table of tables) {
      for (const privilege of ["select", "insert", "update", "delete", "truncate"]) {
        const result = await db.query<{ allowed: boolean }>(
          "select has_table_privilege(current_user, $1::text, $2::text) as allowed",
          [table, privilege],
        );
        assert.equal(result.rows[0].allowed, false, `${privilege} en ${table}`);
      }
    }
  });

  test(`RLS oculta las filas a ${role} incluso con SELECT concedido`, async () => {
    await setupAgenda();
    await db.exec(`
      insert into products(name,category,price) values ('QA','remera',100);
      insert into days(date) values ('${tuesday}');
      ${booking("10:00")};
      reset role;
      grant select on ${tables.join(", ")} to ${role};
      set local role ${role};
    `);
    for (const table of tables) {
      assert.deepEqual((await db.query(`select * from ${table}`)).rows, [], table);
    }
  });
}

test("rechaza solapamientos entre servicios y permite turnos contiguos o de otra fecha", async () => {
  await setupAgenda();
  assert.deepEqual((await db.query(booking("11:00"))).rows,
    [{ duration: 60, status: "confirmed" }]);
  await rejected(booking("11:00"), "23P01");
  await rejected(booking("10:30"), "23P01");
  await rejected(booking("11:30", tuesday, short), "23P01");
  await db.query(booking("10:00"));
  await db.query(booking("12:00"));
  await db.query(booking("11:00", "2099-01-07"));
  await rejected("update bookings set time='11:30' where time='12:00'", "23P01");
});

test("cancelar libera el horario y reconfirmar vuelve a validar la ocupación", async () => {
  await setupAgenda();
  await db.query(booking("11:00"));
  await db.exec("update bookings set status='cancelled'");
  await db.query(booking("11:30", tuesday, short));
  await rejected("update bookings set status='confirmed' where status='cancelled'", "23P01");
});

test("horario por defecto de martes a sábado, cada media hora y hasta las 20", async () => {
  await setupAgenda();
  await rejected(booking("10:00", "2099-01-05"), "PT409");
  await rejected(booking("10:00", sunday), "PT409");
  for (const time of ["09:30", "10:15", "19:30", "20:00"]) {
    await rejected(booking(time), "PT409");
  }
  await db.query(booking("10:00"));
  await db.query(booking("19:00", "2099-01-10"));
});

test("una excepción abre el domingo y protege los turnos al moverla, acortarla o borrarla", async () => {
  await setupAgenda();
  await db.exec(`insert into days(date,opens,closes) values ('${sunday}','12:15','13:45')`);
  for (const time of ["11:45", "12:30", "13:15"]) {
    await rejected(booking(time, sunday), "PT409");
  }
  await db.query(booking("12:45", sunday));
  await rejected("update days set date='2099-01-12'", "PT409");
  await rejected("update days set closes='13:30'", "PT409");
  await rejected("delete from days", "PT409");
  await db.exec("update bookings set status='cancelled'; delete from days");
  await rejected(booking("12:45", sunday), "PT409");
});

test("el cierre extraordinario respeta reservas confirmadas y bloquea nuevas", async () => {
  await setupAgenda();
  const close = `insert into days(date,closed) values ('${tuesday}',true)`;
  await db.query(booking("10:00"));
  await rejected(close, "PT409");
  await db.exec(`update bookings set status='cancelled'; ${close}`);
  await rejected(booking("10:00"), "PT409");
  await rejected("update bookings set status='confirmed'", "PT409");
  await db.exec("delete from days");
  await db.query(booking("10:00"));
});

// Ejecutar al final: la migración cambia las reglas de la agenda original.
describe("migración multibarbero", () => {
  const corte = "83428560-2522-41fc-8847-9df882451001";
  const combo = "83428560-2522-41fc-8847-9df882451003";
  const other = "55555555-5555-4555-8555-555555555555";
  const primary = "(select id from barbers where is_primary)";
  const second = `'${other}'`;
  const date = "2099-01-07";

  async function rows(sql: string) {
    return (await db.query(sql)).rows;
  }

  function reserve(time: string, barber = primary, email = "nuevo@example.com", day = date, id = corte) {
    return `insert into bookings(service_id,barber_id,date,time,name,email,whatsapp)
      values ('${id}',${barber},'${day}','${time}','Nuevo','${email}','1122334455')
      returning duration`;
  }

  before(async () => {
    await db.exec(`
      update services set duration=30, price=17321.50 where id='${corte}';
      insert into services(id,name,duration,price) values ('${combo}','Servicio anterior',60,23456);
      ${booking("10:30", tuesday, combo)};
      ${booking("12:00", tuesday, corte)};
      update bookings set status='cancelled', email='  QA@Example.COM ' where time='12:00';
    `);
    await db.exec(await readFile(new URL("multibarber.sql", directory), "utf8"));
    await db.exec(`
      alter table auth.users add column email text, add column email_confirmed_at timestamptz,
        add column deleted_at timestamptz, add column is_anonymous boolean default false;
      update auth.users set email=case when id='${admin}' then 'admin@example.com' else 'staff@example.com' end,
        email_confirmed_at=now();
    `);
    await db.exec(await readFile(new URL("barber-access.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("barber-directory.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("barber-hours.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("delete-barber.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("barber-notifications.sql", directory), "utf8"));
    // Simular únicamente el transporte, dejando los triggers y RLS reales.
    await db.exec(`
      create schema realtime;
      grant usage on schema realtime to authenticated, service_role;
      create table realtime.messages(topic text, extension text, payload jsonb, private boolean);
      alter table realtime.messages enable row level security;
      grant select on realtime.messages to authenticated,service_role;
      create function realtime.topic() returns text language sql stable as $$
        select current_setting('realtime.topic', true)
      $$;
      create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$
        insert into realtime.messages values ($3,'broadcast',$1,$4)
      $$;
    `);
    await db.exec(await readFile(new URL("realtime.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("booking-limits.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("booking-limits-three.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("shop-hours.sql", directory), "utf8"));
    await db.exec(await readFile(new URL("permanent-bans.sql", directory), "utf8"));
  });

  beforeEach(async () => {
    await db.exec(`
      set local role service_role;
      insert into barbers(id,name,active) values (${second},'Segundo',true);
    `);
  });

  test("directorio de Auth, vinculación por UUID y sincronización al revocar", async () => {
    const directory = `select barber_directory('${admin}')->'accounts' as accounts`;
    const link = `select link_barber_account('${admin}',${second},'${customer}')`;
    await rejected(directory.replace(admin, customer), "PT403");
    await rejected(link.replace(admin, customer), "PT403");
    await rejected(link.replace(customer, admin), "PT409");
    await db.exec(`reset role; delete from user_roles where user_id='${customer}';
      update auth.users set email_confirmed_at=null where id='${customer}'`);
    await rejected(link, "PT404");
    await db.exec(`update auth.users set email_confirmed_at=now() where id='${customer}'; set local role service_role`);
    const initial = await rows(directory);
    await db.query(link);
    await rejected(link.replace(second, primary), "PT409");
    assert.deepEqual(await rows(`select role,barber_id=${second} as linked from user_roles where user_id='${customer}'`),
      [{role:"BARBER",linked:true}]);
    assert.equal(JSON.stringify(await rows(directory)).includes(customer), false);
    await db.query(`select revoke_barber_access('${admin}',${second},'${customer}')`);
    assert.deepEqual(await rows(directory), initial);
    await db.exec("reset role; set local role authenticated");
    await rejected(directory, "42501");
    await rejected(link, "42501");
  });

  test("BARBER ve solo su agenda, incluso con reservas simultáneas, y pierde acceso al revocar", async () => {
    await db.query(reserve("10:00", primary));
    await db.query(reserve("10:00", second));
    await db.query(`select grant_barber_access('${admin}',${second},'Staff@Example.com')`);
    const query = `select * from barber_schedule('${customer}')`;
    const own = await rows(query);
    assert.deepEqual(own, await rows(`select id,name,date,time,duration,status from bookings where barber_id=${second}`));
    assert.equal(own.length, 1);
    await db.query(`update barbers set active=false where id=${second}`);
    await rejected(query, "PT403");
    await db.query(`update barbers set active=true where id=${second}`);
    await rejected(`select revoke_barber_access('${admin}',${primary},'${customer}')`, "PT409");
    await db.query(`select revoke_barber_access('${admin}',${second},'${customer}')`);
    await rejected(query, "PT403");
    assert.deepEqual(await rows(`select user_id from barber_access_list('${admin}') where id=${second}`), [{user_id:null}]);
  });

  test("solo ADMIN autoriza una cuenta verificada y no puede reasignar un ADMIN", async () => {
    const authorize = `select grant_barber_access('${admin}',${second},'staff@example.com')`;
    await rejected(authorize.replace(admin, customer), "PT403");
    await rejected(authorize.replace("staff@", "admin@"), "PT409");
    await rejected(authorize.replace("staff@", "missing@"), "PT404");
    await db.query(authorize);
    await rejected(authorize.replace(second, primary), "PT409");
    await db.exec("reset role; set local role authenticated");
    await rejected(authorize, "42501");
    await rejected(`select * from barber_schedule('${customer}')`, "42501");
    await rejected(`select * from barber_access_list('${admin}')`, "42501");
    await rejected(`select revoke_barber_access('${admin}',${second},'${customer}')`, "42501");
    await rejected("update user_roles set role='ADMIN'", "42501");
  });

  test("horarios propios, dos franjas, cierre y revocación", async () => {
    const ranges = [{from:"10:15",to:"12:00"},{from:"16:00",to:"21:00"}];
    const update = (day: unknown) => `select barber_hours('${customer}','${JSON.stringify([null,null,day,[],null,null,null])}')`;
    await rejected(update(ranges), "PT403");
    await db.query(`select link_barber_account('${admin}',${second},'${customer}')`);
    await db.query(reserve("13:00",second));
    await db.query(update(ranges));
    await rejected(update([...ranges,ranges[1]]), "23514");
    await rejected(update([ranges[0],ranges[0]]), "23514");
    await rejected(update([{from:"11:00",to:"11:30"}]), "23514");
    await db.query(reserve("10:00",primary));
    await db.query(reserve("10:15",second));
    await db.query(reserve("16:00",second));
    for (const time of ["11:45","14:30","17:00","19:45"]) {
      await rejected(reserve(time,second), "PT409");
    }
    await rejected(reserve("10:00",second,"test@example.com","2099-01-08"), "PT409");
    assert.equal((await rows(`select id from bookings where barber_id=${second} and time='13:00'`)).length,1);
    await db.query(`update barbers set active=false where id=${second}`);
    await rejected(update(null), "PT403");
    await db.query(`update barbers set active=true where id=${second}`);
    await db.query(`select revoke_barber_access('${admin}',${second},'${customer}')`);
    await rejected(update(null), "PT403");
    await db.exec("reset role; set local role authenticated");
    await rejected(update(null), "42501");
  });

  test("el aviso solo llega al profesional asignado y prioriza su cuenta verificada", async () => {
    await db.query(reserve("10:00", second));
    const recipient = `select booking_recipient(id,${second},date,time) as email from bookings where date='${date}' and barber_id=${second}`;
    assert.deepEqual(await rows(recipient), [{email:null}]);
    await db.query(`update barbers set notification_email='manual@example.com' where id=${second}`);
    assert.deepEqual(await rows(recipient), [{email:"manual@example.com"}]);
    await db.query(`select link_barber_account('${admin}',${second},'${customer}')`);
    assert.deepEqual(await rows(recipient), [{email:"staff@example.com"}]);
    assert.deepEqual(await rows(recipient.replace(second,primary)), [{email:null}]);
    await db.query(`update bookings set status='cancelled' where barber_id=${second}`);
    assert.deepEqual(await rows(recipient), [{email:null}]);
    for (const role of ["anon","authenticated"]) {
      await db.exec(`reset role; set local role ${role}`);
      await rejected(`select booking_recipient(null,null,null,null)`, "42501");
    }
  });

  test("Realtime aísla dos barberos, incluye al admin y excluye cuentas revocadas", async () => {
    const otherUser = "33333333-3333-4333-8333-333333333333";
    await db.exec(`reset role;
      insert into auth.users(id,email,email_confirmed_at) values ('${otherUser}','other@example.com',now());
      set local role service_role;
      select link_barber_account('${admin}',${primary},'${customer}');
      select link_barber_account('${admin}',${second},'${otherUser}')`);
    const events = () => rows("select topic, payload->>'kind' as kind, payload->>'time' as time from realtime.messages where private order by topic");
    const event = (user: string,kind: string,time="10:00") => ({topic:"agenda:"+user,kind,time});
    const clear = () => db.exec("reset role; truncate realtime.messages; set local role service_role");
    await db.query(reserve("10:00"));
    assert.deepEqual(await events(),[event(admin,"created"),event(customer,"created")]);
    assert.deepEqual(await rows("select distinct payload from realtime.messages"),[{payload:{kind:"created",date,time:"10:00"}}]);
    await db.exec(`reset role; set local role authenticated; set local "realtime.topic"='agenda:${admin}'`);
    assert.equal((await events()).length,0);
    await db.exec(`set local "realtime.topic"='agenda:${customer}'`);
    assert.deepEqual(await events(),[event(customer,"created")]);
    await rejected("insert into realtime.messages values ('spam','broadcast','{}',true)", "42501");
    await clear();
    await db.query(`update bookings set barber_id=${second},time='10:45' where date='${date}'`);
    assert.deepEqual(await events(),[event(admin,"assigned","10:45"),event(customer,"removed"),event(otherUser,"assigned","10:45")]);
    await clear();
    await db.query(`update bookings set time='11:30' where date='${date}'`);
    assert.deepEqual(await events(),[event(admin,"rescheduled","11:30"),event(otherUser,"rescheduled","11:30")]);
    await clear();
    await db.query(`update bookings set status='cancelled' where date='${date}'`);
    assert.deepEqual(await events(),[event(admin,"cancelled","11:30"),event(otherUser,"cancelled","11:30")]);
    await clear();
    await db.query(`select revoke_barber_access('${admin}',${second},'${otherUser}')`);
    await db.query(`delete from bookings where date='${date}'`);
    assert.deepEqual(await events(),[event(admin,"deleted","11:30")]);
  });

  test("la cuota web cruza IP y navegador, no penaliza errores y vence a las 168 horas", async () => {
    const online = (time:string, agent="chrome", ip="2001:db8::1", barber=other) =>
      `select reserve_online('${ip}','${agent}','${JSON.stringify({
        service_id:corte,barber_id:barber,date,time,name:"Leo",whatsapp:"1122334455",email:"leo@example.com"
      })}') as receipt`;
    const limits = "select ip,blocked_at is not null as blocked from list_booking_limits()";
    await db.query(reserve("10:00",second));
    await rejected(online("10:00"),"23P01");
    assert.deepEqual(await rows(limits),[]);
    await db.query(online("10:45"));
    assert.deepEqual(await rows(online("10:45")),[{receipt:{duplicate:true}}]);
    assert.deepEqual(await rows(limits),[{ip:"2001:db8::1",blocked:false}]);
    const main = (await db.query<{id:string}>("select id from barbers where is_primary")).rows[0].id;
    await db.query(online("11:30","chrome","2001:0db8::1",main).replace("Leo","Ana"));
    await db.query(online("12:15","chrome","2001:db8::1",main).replace("Leo","Teo"));
    assert.equal((await rows(limits)).length,3);
    assert.deepEqual(await rows(online("10:45")),[{receipt:{duplicate:true}}]);
    assert.deepEqual(await rows(online("13:00","chrome","2001:0db8::1",main)),[{receipt:{retry_after:604800}}]);
    assert.equal((await rows(limits + " where blocked_at is not null")).length,1);
    assert.equal((await rows("select id from bookings where time='13:00' and date='2099-01-07'")).length,0);
    await db.query(online("11:30","firefox"));
    await db.query(online("12:15","chrome","192.0.2.1"));
    assert.equal((await rows(limits)).length,5);
    await db.exec("delete from booking_limits where ip='192.0.2.1'");
    await db.query(online("13:00","chrome","192.0.2.1"));
    await db.exec("reset role; update booking_limits set expires_at=now() where blocked_at is not null; set local role service_role");
    await db.query(online("13:45"));
    assert.equal((await rows(limits)).length,5);
    assert.deepEqual(await rows(online("14:30")),[{receipt:{retry_after:604800}}]);
    await db.exec("delete from booking_limits where slot=2 and user_agent='chrome'");
    await db.query(online("14:30"));
    assert.deepEqual(await rows(online("15:15")),[{receipt:{retry_after:604800}}]);
    for (const role of ["anon","authenticated"]) {
      await db.exec(`reset role; set local role ${role}`);
      await rejected(online("14:30"), "42501");
      await rejected(limits, "42501");
      await rejected("select * from booking_limits","42501");
    }
  });

  test("semana general, grilla, excepciones, protección de reservas y permisos", async () => {
    const week = Array.from({length:7},(_,i)=>({opens:"09:15",closes:"18:00",closed:i===6}))
    const save = () => `select save_shop_hours('${JSON.stringify(week)}')`
    await db.query(save())
    assert.deepEqual(await rows(`select * from shop_day('${date}')`),[week[2]])
    await db.query(reserve("09:15",second))
    await rejected(reserve("10:15",primary),"PT409")
    await rejected(reserve("17:30",primary),"PT409")
    week[2].closed = true
    await rejected(save(),"PT409")
    assert.deepEqual(await rows(`select closed from shop_day('${date}')`),[{closed:false}])
    await db.query(`insert into days(date,opens,closes) values ('${date}','09:15','20:00')`)
    await db.query(save())
    await db.query(reserve("19:00",primary))
    await rejected(`delete from days where date='${date}'`,"PT409")
    await rejected(reserve("10:00",primary,"test@example.com","2099-01-14"),"PT409")
    await db.exec("reset role; set local role authenticated")
    await rejected(save(),"42501")
  })

  test("bloqueo permanente exacto, independiente de cupos y reversible",async()=>{
    const online = (time:string,agent="chrome",ip="192.0.2.1") =>
      `select reserve_online('${ip}','${agent}','${JSON.stringify({
        service_id:corte,barber_id:other,date,time,name:"Leo",whatsapp:"1122334455",email:"leo@example.com"
      })}') as receipt`
    await db.query(online("10:00"))
    await db.query("select ban_booking_origin(booking_id) from booking_limits")
    await db.query("delete from booking_limits")
    await db.query(`delete from bookings where date='${date}'`)
    assert.deepEqual(await rows(online("10:45")),[{receipt:{banned:true}}])
    await db.query(online("10:45","firefox"))
    await db.query(online("11:30","chrome","192.0.2.2"))
    await db.query("delete from booking_bans")
    await db.query(online("12:15"))
    assert.equal((await rows("select * from booking_limits")).length,3)
    await db.exec("reset role; set local role authenticated")
    await rejected("select ban_booking_origin(null)","42501")
    await rejected("select * from booking_bans","42501")
  })

  test("Oziel conserva turnos, duración y servicio originales, incluso cancelados", async () => {
    assert.deepEqual(await rows("select name,active from barbers where is_primary"),
      [{ name: "Oziel", active: true }]);
    assert.deepEqual(await rows(`select service_id,time,duration,status from bookings
      where barber_id=${primary} and date='${tuesday}' order by time`), [
      { service_id: combo, time: "10:30", duration: 60, status: "confirmed" },
      { service_id: corte, time: "12:00", duration: 30, status: "cancelled" },
    ]);
    assert.deepEqual(await rows(`select count(*)::int as linked, count(distinct c.id)::int as clients
      from bookings b join clients c on c.id=b.client_id where lower(trim(c.email))='qa@example.com'`),
    [{ linked: 2, clients: 1 }]);
  });

  test("solo Corte queda activo, conserva el precio editable y respeta referencias", async () => {
    assert.deepEqual(await rows(`select id,name,duration,price::float8,is_haircut from services
      where active or is_haircut`),
    [{ id: corte, name: "Corte", duration: 45, price: 17321.5, is_haircut: true }]);
    assert.deepEqual(await rows(`select price::float8 from services where id='${combo}'`),
      [{ price: 23456 }]);
    await db.exec(`update services set price=18000 where id='${corte}'`);
    await rejected(`update services set price=-1 where id='${corte}'`, "23514");
    assert.deepEqual(await rows("select price::float8,duration from services where active"),
      [{ price: 18000, duration: 45 }]);
    await rejected(reserve("10:00", primary, "a@example.com", date, combo), "PT404");
    await rejected("update services set duration=45", "42501");
    await rejected("delete from services", "42501");
    await rejected("insert into services(name,duration,price) values ('Extra',30,100)", "42501");
  });

  test("el cierre protege turnos fuera de la nueva grilla sin impedir excepciones compatibles", async () => {
    await db.exec(`insert into days(date,opens,closes) values ('${tuesday}','10:00','11:30')`);
    await rejected(`update days set closes='11:29' where date='${tuesday}'`, "PT409");
    await db.exec(`update bookings set status='cancelled' where date='${tuesday}'`);
    await db.exec(`update days set closed=true where date='${tuesday}'`);
  });

  test("exige barbero y genera el vínculo al cliente sin aceptar cambios directos", async () => {
    await rejected(booking("10:00", date, corte), "PT404");
    await rejected("update barbers set active=false where is_primary", "23514");
    await db.query(reserve("10:00"));
    await db.exec(`update bookings set client_id=(select id from clients where email='qa@example.com')
      where date='${date}'`);
    const contact = `select c.email from bookings b join clients c on b.client_id=c.id
      where b.date='${date}'`;
    assert.deepEqual(await rows(contact), [{ email: "nuevo@example.com" }]);
    await db.exec(`update bookings set email=' QA@example.com ' where date='${date}'`);
    assert.deepEqual(await rows(contact), [{ email: "qa@example.com" }]);
    await rejected("delete from clients", "42501");
  });

  test("la exclusión por barbero cubre solapamientos parciales con turnos anteriores", async () => {
    await rejected(reserve("10:00", primary, "a@example.com", tuesday), "23P01");
    await db.query(reserve("10:00", second, "a@example.com", tuesday));
    await db.query(reserve("11:30", primary, "b@example.com", tuesday));
    await db.query(reserve("10:00"));
    await db.query(reserve("10:00", second));
    await rejected(`update bookings set barber_id=${primary} where barber_id=${second}
      and date='${date}'`, "23P01");
    const filter = `date='${date}' and barber_id=${primary}`;
    await db.exec(`update bookings set status='cancelled' where ${filter}`);
    await db.query(reserve("10:00"));
    await rejected(`update bookings set status='confirmed' where ${filter}
      and status='cancelled'`, "23P01");
  });

  test("grilla de 45 minutos desde la apertura y excepciones compartidas", async () => {
    for (const time of ["09:15", "10:30", "19:45"]) {
      await rejected(reserve(time), "PT409");
    }
    for (const time of ["10:00", "10:45", "19:00"]) {
      assert.deepEqual(await rows(reserve(time)), [{ duration: 45 }]);
    }
    await rejected(reserve("12:15", second, "a@example.com", sunday), "PT409");
    await db.exec(`insert into days(date,opens,closes) values ('${sunday}','12:15','13:45')`);
    for (const barber of [primary, second]) {
      await rejected(reserve("12:45", barber, "a@example.com", sunday), "PT409");
      await db.query(reserve("13:00", barber, "a@example.com", sunday));
    }
    await db.exec(`update bookings set status='cancelled' where barber_id=${primary} and date='${sunday}'`);
    await rejected(`update days set closed=true where date='${sunday}'`, "PT409");
  });

  test("el correo normalizado identifica al cliente entre barberos y fechas", async () => {
    await db.query(reserve("10:00", primary, " QA@example.COM "));
    await db.query(reserve("10:00", second, "qa@example.com"));
    await db.query(reserve("10:45", second, "otro@example.com"));
    assert.deepEqual(await rows(`select lower(trim(c.email)) as email,count(*)::int as total
      from bookings b join clients c on b.client_id=c.id
      group by c.id,c.email order by email`), [
      { email: "otro@example.com", total: 1 },
      { email: "qa@example.com", total: 4 },
    ]);
    assert.deepEqual(await rows("select count(*)::int as total from clients"), [{ total: 2 }]);
  });

  test("un conflicto revierte el alta y la actualización del cliente", async () => {
    await db.query(reserve("10:00"));
    const snapshot = await rows("select * from clients order by id");
    await rejected(reserve("10:00", primary, "fallo@example.com"), "23P01");
    await rejected(reserve("10:00", primary, "qa@example.com"), "23P01");
    assert.deepEqual(await rows("select * from clients order by id"), snapshot);
  });

  test("desactivar impide reservar o reasignar sin perder el historial", async () => {
    await db.query(reserve("10:00", second));
    await db.query(reserve("10:45"));
    await db.exec(`update barbers set active=false where id=${second}`);
    await rejected(reserve("11:30", second), "PT404");
    await rejected(`update bookings set barber_id=${second} where date='${date}'
      and time='10:45'`, "PT404");
    assert.deepEqual(await rows(`select status from bookings where barber_id=${second}`),
      [{ status: "confirmed" }]);
    await db.exec(`update bookings set status='cancelled' where barber_id=${second}`);
    await rejected(`update bookings set status='confirmed' where barber_id=${second}`, "PT404");
    await db.query(`delete from barbers where id=${second}`);
    assert.deepEqual(await rows(`select status from bookings where barber_id is null`), [{status:"cancelled"}]);
  });

  test("eliminar con agenda y usuario conserva reservas y permite reasignar", async () => {
    await db.query(`select link_barber_account('${admin}',${second},'${customer}')`);
    await db.query(reserve("10:00",second));
    await db.query(reserve("10:45",second));
    await db.query(reserve("10:00",primary));
    await rejected("delete from barbers where is_primary", "23514");
    await rejected(`update bookings set barber_id=null where barber_id=${second}`, "PT404");
    await db.query(`delete from barbers where id=${second}`);
    assert.deepEqual(await rows(`select id from barbers where id=${second}`), []);
    await rejected(`select barber_schedule('${customer}')`, "PT403");
    assert.deepEqual(await rows(`select role,barber_id from user_roles where user_id='${customer}'`), [{role:"CUSTOMER",barber_id:null}]);
    assert.deepEqual(await rows("select former_barber_name,status from bookings where barber_id is null"),
      Array(2).fill({former_barber_name:"Segundo",status:"confirmed"}));
    await rejected(`update bookings set barber_id=${primary} where barber_id is null and time='10:00'`, "23P01");
    await db.query(`update bookings set barber_id=${primary} where barber_id is null and time='10:45'`);
    await db.query("update bookings set status='cancelled' where barber_id is null");
    assert.deepEqual(await rows("select status from bookings where barber_id is null"), [{status:"cancelled"}]);
  });

  for (const role of ["anon", "authenticated"]) {
    test(`${role} sin permisos directos y con RLS en clientes y barberos`, async () => {
      await db.exec(`reset role; set local role ${role}`);
      for (const table of ["clients", "barbers"]) {
        assert.deepEqual(await rows(`select has_table_privilege(current_user,'${table}',
          'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as allowed`),
        [{ allowed: false }]);
      }
      await db.exec(`reset role; grant select on clients,barbers to ${role}; set local role ${role}`);
      assert.deepEqual(await rows("select * from clients"), []);
      assert.deepEqual(await rows("select * from barbers"), []);
    });
  }
});
