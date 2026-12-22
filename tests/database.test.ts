import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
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

  const directory = new URL("../supabase/", import.meta.url);
  const files = (await readdir(directory)).filter(f => f.endsWith(".sql")).sort();
  for (const file of files) {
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
