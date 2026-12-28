# Acceso individual a la agenda

## Permisos

| Rol | Pantalla | Permisos |
|---|---|---|
| ADMIN | /admin/accesos | Vincular una cuenta existente a un barbero activo libre y revocar la asignación. Conserva la gestión completa del panel. |
| BARBER | /barbero | Lectura de sus turnos confirmados y cancelados. Edición de sus horarios semanales. |
| CUSTOMER | /login | Sin acceso a las agendas internas. |

La tienda pública sigue disponible para visitantes. El rol BARBER carece de acceso a las APIs administrativas de productos, clientes, precios, profesionales, horarios, permisos y edición de turnos.

## Alta y revocación

1. Aplicar supabase/barber-access.sql una vez después de roles.sql y multibarber.sql. Luego aplicar supabase/barber-directory.sql antes de publicar el selector de cuentas.
2. El profesional puede registrarse sin invitación desde /login?modo=registro con nombre, correo y contraseña. Supabase Auth confirma el correo y vuelve a /login, que debe estar entre las URL de redirección permitidas. La plantilla Confirm signup usa {{ .ConfirmationURL }}. La sesión del panel se inicia con NextAuth. El administrador también puede invitar desde /admin/accesos. En ambos casos la cuenta comienza como CUSTOMER y el perfil profesional se crea en Barberos. Una ficha de cliente que reservó como invitado es independiente de Auth.
3. En /admin/accesos, elegir la cuenta registrada y el profesional. Actualizar vuelve a consultar Supabase Auth. Las cuentas pendientes de verificación y ADMIN se muestran deshabilitadas. La asignación es uno a uno.
4. El profesional ingresa por /login. El servidor lo dirige a /barbero.
5. Revocar el acceso devuelve la cuenta a CUSTOMER. Desactivar al profesional bloquea la lectura durante la inactividad y conserva la asignación. Para eliminar al profesional hay que revocar primero el acceso y respetar las restricciones del historial.

## Contratos

GET /api/admin/access devuelve barbers con las vinculaciones y accounts con las cuentas de Auth sin vínculo. POST y DELETE exigen user_id y barber_id. Al vincular por UUID se comprueba la verificación del correo y se crea el rol si falta. Al revocar, la cuenta vuelve al selector. El servidor valida el rol ADMIN y las funciones SQL vuelven a comprobar el actor. Los cambios se resuelven en una transacción de PostgreSQL.

GET /api/barber/bookings usa el ID autenticado por NextAuth y obtiene el barbero activo desde user_roles. Los parámetros enviados por el navegador no cambian el alcance. PostgreSQL filtra por barber_id antes de entregar los turnos. Los resultados privados se sirven sin caché y el panel vuelve a consultar al recuperar el foco.

## Verificación

npm test cubre permisos directos, dos reservas simultáneas de profesionales distintos, revocación y desactivación. Tras npm run build, npx playwright test --workers=1 prueba la autorización y revocación en sesiones independientes con Supabase simulado.
