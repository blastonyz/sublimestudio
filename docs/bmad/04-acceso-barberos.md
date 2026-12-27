# Acceso individual a la agenda

## Permisos

| Rol | Pantalla | Permisos |
|---|---|---|
| ADMIN | /admin/accesos | Vincular una cuenta existente a un barbero activo libre y revocar la asignación. Conserva la gestión completa del panel. |
| BARBER | /barbero | Lectura de sus turnos confirmados y cancelados, con nombre, día, hora y duración. |
| CUSTOMER | /login | Sin acceso a las agendas internas. |

La tienda pública sigue disponible para visitantes. El rol BARBER carece de acceso a las APIs administrativas de productos, clientes, precios, profesionales, horarios, permisos y edición de turnos.

## Alta y revocación

1. Aplicar supabase/barber-access.sql una vez después de roles.sql y multibarber.sql. Publicar la aplicación con el nuevo rol.
2. Dar de alta al profesional en Barberos. Crear y verificar su cuenta individual de Supabase Auth. La cuenta comienza como CUSTOMER. Una ficha de cliente que reservó como invitado es independiente de Auth.
3. En Accesos, ingresar su correo y elegir el profesional. La asignación es uno a uno. Las cuentas ADMIN quedan protegidas contra cambios desde esta pantalla.
4. El profesional ingresa por /login. El servidor lo dirige a /barbero.
5. Revocar el acceso devuelve la cuenta a CUSTOMER. Desactivar al profesional bloquea la lectura durante la inactividad y conserva la asignación. Para eliminar al profesional hay que revocar primero el acceso y respetar las restricciones del historial.

## Contratos

GET /api/admin/access lista barberos y asignaciones. POST recibe email y barber_id. DELETE exige user_id y barber_id para proteger una asignación posterior. El servidor valida el rol ADMIN y las funciones SQL vuelven a comprobar el actor. Los cambios se resuelven en una transacción de PostgreSQL.

GET /api/barber/bookings usa el ID autenticado por NextAuth y obtiene el barbero activo desde user_roles. Los parámetros enviados por el navegador no cambian el alcance. PostgreSQL filtra por barber_id antes de entregar los turnos. Los resultados privados se sirven sin caché y el panel vuelve a consultar al recuperar el foco.

## Verificación

npm test cubre permisos directos, dos reservas simultáneas de profesionales distintos, revocación y desactivación. Tras npm run build, npx playwright test --workers=1 prueba la autorización y revocación en sesiones independientes con Supabase simulado.
