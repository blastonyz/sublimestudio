# Sublime Studio · Agenda compartida

Esta iteración reemplaza las reglas de agenda y servicios de las historias RES-1, ADM-2 y ADM-3 de la primera entrega.

## Historias y aceptación

- RES-3. Al reservar, elegir explícitamente un barbero activo antes del calendario. Oziel aparece primero. Cambiar de barbero descarta la selección de hora y vuelve a consultar disponibilidad. El resumen identifica al profesional, el día, la hora y el precio del corte.
- RES-4. Cada corte ocupa 45 minutos. Todos comparten excepciones y horarios en hora argentina. Las opciones parten de la apertura cada 45 minutos y terminan dentro de la jornada. De 10 a 20 se ofrecen 13 inicios, de 10:00 a 19:00. Dos profesionales pueden atender simultáneamente. Una segunda reserva superpuesta para el mismo profesional devuelve 409. Cancelar libera su horario.
- ADM-4. Desde /admin se pueden crear, renombrar, desactivar y eliminar barberos salvo el principal. Aplicar supabase/delete-barber.sql después de barber-hours.sql. Al eliminar se conserva cada turno con su estado y el nombre anterior. El filtro Sin barbero permite encontrar los turnos para reasignarlos o cancelarlos.
- CLI-1. Cada alta pública o administrativa guarda nombre, WhatsApp y correo en la misma transacción. Se deduplica por correo en minúsculas sin espacios exteriores. Cada turno conserva sus datos de contacto. El listado privado permite buscar clientes. Una reserva fallida revierte todo cambio a la ficha. Los clientes reservan como invitados.
- PRE-1. El único servicio reservable es Corte. El administrador edita el precio en ARS. Los cambios se reflejan en la web y el formulario. Se preservan los servicios históricos para consultar turnos anteriores.

## Contratos y almacenamiento

- GET /api/barbers devuelve los activos. GET y POST /api/admin/barbers, PATCH y DELETE /api/admin/barbers/{id}. Alta y edición reciben name y active. Oziel se identifica mediante is_primary.
- GET /api/admin/clients devuelve id, name, email y whatsapp. Solo ADMIN accede a las fichas.
- GET /api/services y GET /api/admin/services devuelven el corte de services, identificado por is_haircut. PATCH /api/admin/services/{id} recibe únicamente price.
- GET /api/availability y POST /api/bookings agregan barber_id UUID al contrato vigente. Las altas y ediciones del panel también lo envían. PostgreSQL asigna client_id y duración. RLS protege barbers y clients, y la exclusión GiST combina profesional y rango semiabierto.
- La asignación de un barbero representa capacidad de atención. Los permisos para ingresar al panel siguen bajo user_roles.

## Entrega

Ejecutar supabase/multibarber.sql una vez sobre la instalación de agenda.sql antes de habilitar la nueva versión. Coordinar una ventana con el deploy para evitar mezclar grillas. Requiere btree_gist. La migración mantiene fecha, hora, duración y servicio de reservas existentes, las asigna al principal y crea sus fichas. Probar creación simultánea con dos barberos, cancelación, listado privado y edición del precio. La reversión de esquema requiere restaurar una copia previa y conciliar altas posteriores.
